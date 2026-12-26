// Extraction off the main thread. Parsing a page and running Readability over it takes from a quarter of a
// second to several seconds for a large page, and rewriting its body as Markdown can take as long again. The
// thread that does it answers nothing else meanwhile. The server answers the reader on its main thread, so the
// pages it fetches in the background are read on another.
import { Worker } from "node:worker_threads";
import type { ExtractedArticle } from "./extract.ts";
import { EXTRACT_WORKER_MARK, readPage, type ExtractAnswer, type ExtractRequest, type PageReading } from "./extract-worker.ts";

/** A page that is not read within this time is given up: the worker is stopped and the page has no text. */
export const EXTRACT_TIMEOUT_MS = 30_000;
/** The worker is stopped once nothing has been asked of it for this long, and started again when needed. */
export const EXTRACT_IDLE_MS = 30_000;
/**
 * The most memory the worker's heap may take, in megabytes: what the example service files give the whole server.
 * A page that needs more has no text.
 */
const EXTRACT_HEAP_MB = 256;

const NOTHING: PageReading = { extracted: { title: "", text: "", html: "", publishedAt: null, matched: false }, converted: null };

interface Job {
  request: ExtractRequest;
  resolve: (reading: PageReading) => void;
}

export interface ExtractThreadOptions {
  /** What starts the worker. Tests pass one that fails, or one that never answers. */
  spawn?: () => Worker;
  timeoutMs?: number;
  idleMs?: number;
}

export interface ExtractThread {
  /** What `extractArticle` returns for the page, worked out on the worker thread. */
  extract(html: string, url: string, maxChars?: number, contentSelector?: string | null): Promise<ExtractedArticle>;
  /**
   * The same, with the body rewritten as Markdown by `convertContent` on the worker thread too, embeds kept as
   * links: what full content stores. `converted` is null for a page without a body.
   */
  extractContent(html: string, url: string, maxChars: number, contentSelector: string | null, language: string): Promise<PageReading>;
  /** Settles once no page is being read or waits. For tests that go on when the work they started is done. */
  idle(): Promise<void>;
  /** Stops the worker. Pages waiting get no text. */
  close(): Promise<void>;
}

/** Starts the worker thread. The mark in its data tells the module it loads that it is the one to listen. */
export const spawnExtractWorker = (): Worker =>
  new Worker(new URL("./extract-worker.ts", import.meta.url), {
    workerData: { [EXTRACT_WORKER_MARK]: true },
    resourceLimits: { maxOldGenerationSizeMb: EXTRACT_HEAP_MB },
  });

/**
 * One worker thread that reads pages one after another, in the order they were asked for. It is started at the
 * first page. A page that makes the worker fail, or takes longer than the timeout, gets an empty extraction, as
 * an unreadable page does; the pages after it are read by a new worker. Where no worker can be started at all,
 * the pages are read on the calling thread, as they were before there was a worker.
 */
export function createExtractThread(options: ExtractThreadOptions = {}): ExtractThread {
  const spawn = options.spawn ?? spawnExtractWorker;
  const timeoutMs = options.timeoutMs ?? EXTRACT_TIMEOUT_MS;
  const idleMs = options.idleMs ?? EXTRACT_IDLE_MS;
  /** The page being read first, then those waiting. */
  const jobs: Job[] = [];
  let worker: Worker | null = null;
  let ready = false;
  /** Set once a worker failed before it had loaded: there is no point in starting another. */
  let unavailable = false;
  let nextId = 1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const whenIdle: Array<() => void> = [];

  const inline = ({ request, resolve }: Job) => {
    let reading = NOTHING;
    try {
      reading = readPage(request);
    } catch {
      // as an unreadable page
    }
    resolve(reading);
  };

  /** Lets go of the worker without waiting for it: its events are no longer heard. */
  const drop = () => {
    clearTimeout(timer);
    const dropped = worker;
    worker = null;
    ready = false;
    if (dropped) {
      dropped.removeAllListeners();
      // A late failure of a worker already let go must not bring the process down.
      dropped.on("error", () => {});
      void dropped.terminate();
    }
  };

  /** Sends the first page to the worker, or stops the worker later when none waits. */
  const next = () => {
    clearTimeout(timer);
    const job = jobs[0];
    if (!job) {
      for (const settle of whenIdle.splice(0)) settle();
      if (worker) {
        timer = setTimeout(drop, idleMs);
        timer.unref();
      }
      return;
    }
    if (unavailable) {
      for (const waiting of jobs.splice(0)) inline(waiting);
      return;
    }
    if (!worker) {
      try {
        worker = start();
      } catch {
        unavailable = true;
        next();
        return;
      }
    }
    // The time to load counts like the time to read a page: a worker that never loads is given up too.
    timer = setTimeout(failed, timeoutMs);
    timer.unref();
    if (ready) worker.postMessage(job.request);
  };

  /** The worker failed, or the page took too long. */
  const failed = () => {
    const loaded = ready;
    drop();
    if (!loaded) {
      unavailable = true;
    } else {
      jobs.shift()?.resolve(NOTHING);
    }
    next();
  };

  const start = (): Worker => {
    const started = spawn();
    // A worker with nothing to read does not keep the process from ending.
    started.unref();
    started.on("message", (answer: ExtractAnswer) => {
      if ("ready" in answer) {
        ready = true;
      } else if (jobs[0]?.request.id === answer.id) {
        jobs.shift()!.resolve({ extracted: answer.extracted, converted: answer.converted });
      } else {
        return;
      }
      next();
    });
    started.on("error", failed);
    started.on("exit", failed);
    return started;
  };

  const ask = (request: Omit<ExtractRequest, "id">) =>
    new Promise<PageReading>((resolve) => {
      jobs.push({ request: { id: nextId++, ...request }, resolve });
      if (jobs.length === 1) next();
    });

  return {
    extract: async (html, url, maxChars = 8000, contentSelector = null) =>
      (await ask({ html, url, maxChars, contentSelector, convertLanguage: null })).extracted,
    extractContent: (html, url, maxChars, contentSelector, language) => ask({ html, url, maxChars, contentSelector, convertLanguage: language }),
    idle: () => (jobs.length === 0 ? Promise.resolve() : new Promise((resolve) => whenIdle.push(resolve))),
    async close() {
      const closing = worker;
      clearTimeout(timer);
      worker = null;
      ready = false;
      closing?.removeAllListeners();
      for (const job of jobs.splice(0)) job.resolve(NOTHING);
      for (const settle of whenIdle.splice(0)) settle();
      await closing?.terminate();
    },
  };
}

let shared: ExtractThread | null = null;

/**
 * `extractArticle` on the worker thread the process shares. For pages read while the server may be answering a
 * reader: those of the runs, of full content and of summaries.
 */
export function extractArticleOffThread(html: string, url: string, maxChars = 8000, contentSelector: string | null = null): Promise<ExtractedArticle> {
  shared ??= createExtractThread();
  return shared.extract(html, url, maxChars, contentSelector);
}

/** `extractArticle` and then `convertContent` of the body it found, both on the shared worker thread. */
export function extractContentOffThread(html: string, url: string, maxChars: number, contentSelector: string | null, language: string): Promise<PageReading> {
  shared ??= createExtractThread();
  return shared.extractContent(html, url, maxChars, contentSelector, language);
}

/** Settles once the shared worker thread has no page to read. For tests. */
export function extractThreadIdle(): Promise<void> {
  return shared?.idle() ?? Promise.resolve();
}
