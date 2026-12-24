// The worker thread of `extract-thread.ts`: takes pages one at a time and answers with what `readPage` finds.
import { parentPort, workerData } from "node:worker_threads";
import { convertContent, type ConvertedContent } from "../feeds/content.ts";
import { extractArticle, type ExtractedArticle } from "./extract.ts";

export interface ExtractRequest {
  id: number;
  html: string;
  url: string;
  maxChars: number;
  contentSelector: string | null;
  /** The output language to rewrite the body as Markdown with, or null for the extraction alone. */
  convertLanguage: string | null;
}

export interface PageReading {
  extracted: ExtractedArticle;
  /** The body as Markdown, the way full content is kept. Null when it was not asked for, or the page has no body. */
  converted: ConvertedContent | null;
}

/** `ready` is sent once, when the worker has loaded; then one answer per request. */
export type ExtractAnswer = { ready: true } | ({ id: number } & PageReading);

/** What a request asks for, on whichever thread runs it. */
export function readPage({ html, url, maxChars, contentSelector, convertLanguage }: Omit<ExtractRequest, "id">): PageReading {
  const extracted = extractArticle(html, url, maxChars, contentSelector);
  const converted = convertLanguage === null || extracted.html.length === 0 ? null : convertContent(extracted.html, url, convertLanguage, { embeds: true });
  return { extracted, converted };
}

/** The key in the worker's data that marks the thread `extract-thread.ts` started. */
export const EXTRACT_WORKER_MARK = "smarternewsExtractWorker";

// Loaded on the calling thread too, for `readPage` and the types, and that thread may itself be a worker of
// something else: only the thread started with the mark listens.
if (parentPort && (workerData as Record<string, unknown> | null)?.[EXTRACT_WORKER_MARK] === true) {
  const port = parentPort;
  port.on("message", (request: ExtractRequest) => {
    port.postMessage({ id: request.id, ...readPage(request) } satisfies ExtractAnswer);
  });
  port.postMessage({ ready: true } satisfies ExtractAnswer);
}
