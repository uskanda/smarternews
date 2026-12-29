import { describe, expect, it } from "vitest";
import { testServer } from "./testing.ts";

const BUSY = "https://busy.example.org/feed.xml";
const QUIET = "https://quiet.example.org/feed.xml";
const DAY = 24 * 3_600_000;

function rss(title: string, keys: string[]): string {
  const body = keys
    .map(
      (key, index) =>
        `<item><title>${key}</title><guid>${key}</guid><link>https://${title}.example.org/${key}</link>` +
        `<description>About ${key}.</description><pubDate>${new Date(Date.parse("2026-03-01T11:00:00.000Z") - index * 60_000).toUTCString()}</pubDate></item>`,
    )
    .join("");
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title><link>https://${title}.example.org/</link>${body}</channel></rss>`;
}

/** A feed with six articles stored today and one with five: the second delivers little, the first does not. */
async function seeded() {
  const s = testServer();
  const tools = s.category("Tools");
  const generated = s.article(tools.id);
  s.site.set(BUSY, rss("busy", ["b1", "b2", "b3", "b4", "b5", "b6"]));
  const busy = await (await s.post("/api/v1/feeds", { url: BUSY, categoryId: tools.id })).json();
  s.site.set(QUIET, rss("quiet", ["q1", "q2", "q3", "q4", "q5"]));
  const quiet = await (await s.post("/api/v1/feeds", { url: QUIET })).json();
  const titles = async (query: string) => (await (await s.get(`/api/v1/articles${query}`)).json()).items.map((item: { title: string }) => item.title);
  const counts = async () => await (await s.get("/api/v1/counts")).json();
  return { s, tools, generated, busy, quiet, titles, counts };
}

describe("the articles of the feeds that deliver little", () => {
  it("are listed apart: the feed articles of every feed with at most five articles stored in the last 30 days", async () => {
    const { titles, busy, quiet, s } = await seeded();
    expect(await titles("?infrequent=true")).toEqual(["q1", "q2", "q3", "q4", "q5"]);
    const feeds = await (await s.get("/api/v1/feeds")).json();
    expect(feeds.map((feed: { id: number; recentArticleCount: number }) => [feed.id, feed.recentArticleCount])).toEqual([
      [busy.id, 6],
      [quiet.id, 5],
    ]);
  });

  it("can be narrowed to the unread ones, and are counted without the generated articles", async () => {
    const { s, titles, counts } = await seeded();
    expect((await counts()).infrequentUnread).toBe(5);
    const [first] = (await (await s.get("/api/v1/articles?infrequent=true")).json()).items;
    await s.patch(`/api/v1/articles/${first.id}`, { isRead: true });
    expect(await titles("?infrequent=true&unread=true")).toEqual(["q2", "q3", "q4", "q5"]);
    expect((await counts()).infrequentUnread).toBe(4);
  });

  it("take in a feed once it has delivered little for 30 days, with the articles it still holds", async () => {
    const { s, titles, counts } = await seeded();
    s.clock.set(new Date(Date.parse(s.clock().toISOString()) + 31 * DAY).toISOString());
    expect((await titles("?infrequent=true&limit=50")).sort()).toEqual(["b1", "b2", "b3", "b4", "b5", "b6", "q1", "q2", "q3", "q4", "q5"]);
    expect((await counts()).infrequentUnread).toBe(11);
  });

  it("are marked read all at once, and no other article with them", async () => {
    const { s, titles, counts } = await seeded();
    const { asOf } = await (await s.get("/api/v1/articles?infrequent=true")).json();
    s.clock.advance(1000);
    const marked = await (await s.post("/api/v1/articles/mark-read", { infrequent: true, before: new Date(Date.parse(asOf) + 1).toISOString() })).json();
    expect(marked.updated).toBe(5);
    expect(await titles("?infrequent=true&unread=true")).toEqual([]);
    expect((await titles("?unread=true")).sort()).toEqual(["Article 1", "b1", "b2", "b3", "b4", "b5", "b6"]);
    expect((await counts()).infrequentUnread).toBe(0);
  });

  it("are not combined with the recently read articles", async () => {
    const { s } = await seeded();
    expect((await s.get("/api/v1/articles?recentlyRead=true&infrequent=true")).status).toBe(400);
    expect((await s.get("/api/v1/articles?infrequent=yes")).status).toBe(400);
  });
});
