import { getArticle, insertFeed, saveFullContent } from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { describe, expect, it } from "vitest";
import { testServer } from "./testing.ts";

describe("the links in the content of a feed article", () => {
  it("are answered without tracking parameters, while the stored content keeps them as delivered", async () => {
    const s = testServer();
    const feed = insertFeed(s.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: null }, s.clock);
    const body = "Read [the report](https://example.org/report?utm_source=feed&id=7#summary) and [more](https://example.org/more).";
    const id = seedFeedArticle(s.db, feed.id, { title: "Links", body });
    saveFullContent(s.db, id, { markdown: "Whole text with [a link](https://example.org/full?fbclid=abc).", text: "Whole text with a link.", now: s.clock().toISOString() });

    const article = (await (await s.get(`/api/v1/articles/${id}`)).json()) as { body: string; bodyHtml: string; fullContent: { body: string } };

    expect(article.body).toBe("Read [the report](https://example.org/report?id=7#summary) and [more](https://example.org/more).");
    expect(article.bodyHtml).toContain('href="https://example.org/report?id=7#summary"');
    expect(article.bodyHtml).not.toContain("utm_source");
    expect(article.fullContent.body).toBe("Whole text with [a link](https://example.org/full).");
    expect(getArticle(s.db, id).body).toBe(body);
  });
});
