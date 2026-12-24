import { Worker } from "node:worker_threads";
import { describe, expect, it, onTestFinished } from "vitest";
import { extractArticle } from "./extract.ts";
import { convertContent } from "../feeds/content.ts";
import { createExtractThread, extractArticleOffThread, extractContentOffThread, spawnExtractWorker, type ExtractThreadOptions } from "./extract-thread.ts";

const page = (title: string, words = 80) => `<!doctype html><html><head><title>${title}</title>
<meta property="article:published_time" content="2026-03-01T09:00:00Z"></head>
<body><article><h1>${title}</h1><p>${`${title} is what this paragraph is about. `.repeat(words)}</p><p class="more">More of ${title}.</p></article></body></html>`;

function thread(options: ExtractThreadOptions = {}) {
  const created = createExtractThread(options);
  onTestFinished(() => created.close());
  return created;
}

/** A worker that loads and then answers nothing. */
const silent = () => new Worker("const { parentPort } = require('node:worker_threads'); parentPort.postMessage({ ready: true }); parentPort.on('message', () => {});", { eval: true });

describe("extraction on the worker thread", () => {
  it("finds what the extraction on the calling thread finds", async () => {
    const html = page("Batteries");
    const extracted = await thread().extract(html, "https://example.org/a");
    expect(extracted).toEqual(extractArticle(html, "https://example.org/a"));
    expect(extracted.text).toContain("Batteries is what this paragraph is about.");
    expect(extracted.publishedAt).toEqual(new Date("2026-03-01T09:00:00Z"));
  });

  it("passes the length to cut at and the content selector", async () => {
    const html = page("Batteries");
    const extracted = await thread().extract(html, "https://example.org/a", 20, ".more");
    expect(extracted).toEqual(extractArticle(html, "https://example.org/a", 20, ".more"));
    expect(extracted).toMatchObject({ matched: true, text: "More of Batteries." });
  });

  it("rewrites the body as Markdown when asked, as the calling thread would", async () => {
    const html = page("Batteries");
    const { extracted, converted } = await thread().extractContent(html, "https://example.org/a", 100_000, null, "ja");
    const expected = extractArticle(html, "https://example.org/a", 100_000);
    expect(extracted).toEqual(expected);
    expect(converted).toEqual(convertContent(expected.html, "https://example.org/a", "ja", { embeds: true }));
    expect(converted?.markdown).toContain("Batteries is what this paragraph is about.");
  });

  it("has no Markdown for a page without a body", async () => {
    const { extracted, converted } = await thread().extractContent("<html><body></body></html>", "https://example.org/a", 100_000, null, "ja");
    expect(extracted.html).toBe("");
    expect(converted).toBeNull();
  });

  it("answers each page with its own text when several are asked at once", async () => {
    const extract = thread();
    const titles = ["One", "Two", "Three", "Four", "Five"];
    const extracted = await Promise.all(titles.map((title) => extract.extract(page(title), `https://example.org/${title}`)));
    expect(extracted.map((entry) => entry.title)).toEqual(titles);
  });

  it("starts the worker again after it was stopped for having nothing to read", async () => {
    let started = 0;
    const extract = thread({
      idleMs: 10,
      spawn: () => {
        started += 1;
        return spawnExtractWorker();
      },
    });
    expect((await extract.extract(page("One"), "https://example.org/1")).title).toBe("One");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await extract.extract(page("Two"), "https://example.org/2")).title).toBe("Two");
    expect(started).toBe(2);
  });

  it("gives up a page that takes too long, and reads the next one with a new worker", async () => {
    let started = 0;
    const extract = thread({
      timeoutMs: 2000,
      spawn: () => {
        started += 1;
        return started === 1 ? silent() : spawnExtractWorker();
      },
    });
    const [stuck, read] = await Promise.all([extract.extract(page("One"), "https://example.org/1"), extract.extract(page("Two"), "https://example.org/2")]);
    expect(stuck).toEqual({ title: "", text: "", html: "", publishedAt: null, matched: false });
    expect(read.title).toBe("Two");
  });

  it("reads the pages on the calling thread where no worker can be started", async () => {
    const failing = thread({
      spawn: () => {
        throw new Error("no threads here");
      },
    });
    expect((await failing.extract(page("One"), "https://example.org/1")).title).toBe("One");
    const broken = thread({ spawn: () => new Worker("throw new Error('cannot load')", { eval: true }) });
    const html = page("Two");
    expect(await Promise.all([broken.extract(html, "https://example.org/2"), broken.extract(html, "https://example.org/2")])).toEqual([
      extractArticle(html, "https://example.org/2"),
      extractArticle(html, "https://example.org/2"),
    ]);
  });

  it("is shared by the process", async () => {
    expect((await extractArticleOffThread(page("Shared"), "https://example.org/s")).title).toBe("Shared");
    expect((await extractContentOffThread(page("Shared"), "https://example.org/s", 100_000, null, "en")).converted?.text).toContain("More of Shared.");
  });
});
