import { describe, expect, it } from "vitest";
import { createTestDb, fakeClock, seedFeed, seedFeedArticle } from "../testing/db.ts";
import { insertArticle, reviseArticle } from "./articles.ts";
import { createCategory, updateCategory } from "./categories.ts";
import type { Database } from "./database.ts";
import {
  DIGEST_MAX_ARTICLES,
  digestArticles,
  digestPeriodStart,
  getDigest,
  listDigestArticles,
  listDigests,
  markDigestPeriodRead,
  recordDigestOpened,
  saveDigest,
} from "./digests.ts";
import { createFilter } from "./filters.ts";
import { replaceMentions } from "./mentions.ts";

const NOW = "2026-03-01T07:00:00.000Z";
const clock = fakeClock(NOW);

function generated(db: Database, categoryId: number, options: { importance?: number; at?: string; title?: string } = {}): number {
  return insertArticle(db, {
    categoryId,
    kind: "news",
    title: options.title ?? "Generated",
    summary: "The summary.",
    body: "b",
    impact: null,
    importance: options.importance ?? 3,
    unconfirmed: false,
    snippetOnly: false,
    event: null,
    now: options.at ?? "2026-03-01T06:00:00.000Z",
    previousArticleId: null,
    refs: [],
    topicIds: [],
  });
}

function store(db: Database, periodEnd: string, overrides: Partial<Parameters<typeof saveDigest>[1]> = {}): number {
  return saveDigest(db, {
    periodStart: "2026-02-28T19:00:00.000Z",
    periodEnd,
    createdAt: periodEnd,
    trigger: "schedule",
    slot: null,
    executiveSummary: "Summary.",
    sections: [],
    articleCount: 1,
    target: null,
    ...overrides,
  });
}

const period = { start: "2026-02-28T19:00:00.000Z", end: NOW };

describe("the period of a digest", () => {
  it("starts where the last digest ended", () => {
    const db = createTestDb();
    store(db, "2026-02-28T19:00:00.000Z");
    store(db, "2026-02-28T07:00:00.000Z");
    expect(digestPeriodStart(db, new Date(NOW)).toISOString()).toBe("2026-02-28T19:00:00.000Z");
  });

  it("leaves out the digests made of a list", () => {
    const db = createTestDb();
    store(db, "2026-02-28T19:00:00.000Z");
    store(db, "2026-03-01T06:50:00.000Z", { trigger: "list", target: { type: "starred", label: "スター" } });
    expect(digestPeriodStart(db, new Date(NOW)).toISOString()).toBe("2026-02-28T19:00:00.000Z");
  });

  it("starts a day back for the first digest, and when the last one is older than a day", () => {
    const db = createTestDb();
    expect(digestPeriodStart(db, new Date(NOW)).toISOString()).toBe("2026-02-28T07:00:00.000Z");
    store(db, "2026-02-25T07:00:00.000Z");
    expect(digestPeriodStart(db, new Date(NOW)).toISOString()).toBe("2026-02-28T07:00:00.000Z");
  });
});

describe("the articles a digest is made from", () => {
  it("takes generated articles made or revised in the period, by importance and then newest first", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const minor = generated(db, category.id, { importance: 2, at: "2026-03-01T06:00:00.000Z" });
    const major = generated(db, category.id, { importance: 5, at: "2026-03-01T01:00:00.000Z" });
    const newer = generated(db, category.id, { importance: 2, at: "2026-03-01T06:30:00.000Z" });
    generated(db, category.id, { importance: 5, at: "2026-02-28T18:00:00.000Z" });
    const revised = generated(db, category.id, { importance: 4, at: "2026-02-27T00:00:00.000Z" });
    reviseArticle(db, revised, {
      title: "Revised",
      summary: "Now more.",
      body: "b",
      impact: null,
      importance: 4,
      unconfirmed: false,
      snippetOnly: false,
      event: null,
      now: "2026-03-01T02:00:00.000Z",
      refs: [],
      topicIds: [],
    });

    const articles = digestArticles(db, period);
    expect(articles.map((article) => article.id)).toEqual([major, revised, newer, minor]);
    expect(articles[0]).toEqual({ id: major, categoryId: category.id, origin: "generated", title: "Generated", importance: 5, text: "The summary." });
  });

  it("takes feed articles stored in the period, newest first, without those that are hidden", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const feed = seedFeed(db, { categoryId: category.id });
    const older = seedFeedArticle(db, feed, { at: "2026-03-01T01:00:00.000Z", title: "Older" });
    const newer = seedFeedArticle(db, feed, { at: "2026-03-01T05:00:00.000Z", title: "Newer" });
    seedFeedArticle(db, feed, { at: "2026-03-01T04:00:00.000Z", title: "Hidden by a filter" });
    seedFeedArticle(db, feed, { at: "2026-03-01T03:00:00.000Z", title: "A duplicate", duplicateOf: older });
    // Published long ago and delivered now: what counts is when it was stored.
    const late = seedFeedArticle(db, feed, { at: "2026-01-01T00:00:00.000Z", storedAt: "2026-03-01T06:00:00.000Z", title: "Late" });
    seedFeedArticle(db, feed, { at: "2026-02-28T12:00:00.000Z", title: "Before the period" });
    createFilter(db, { action: "hide", scope: { type: "all" }, conditions: [{ fields: ["title"], match: "contains", value: "Hidden" }] }, clock);

    expect(digestArticles(db, period).map((article) => article.id)).toEqual([newer, older, late]);
  });

  it("gives of a feed article its translated title and its summary, or the first 300 characters of what was delivered", () => {
    const db = createTestDb();
    const feed = seedFeed(db, { categoryId: null });
    const plain = seedFeedArticle(db, feed, { at: "2026-03-01T05:00:00.000Z", title: "Plain", body: "x".repeat(2000) });
    const summarized = seedFeedArticle(db, feed, { at: "2026-03-01T04:00:00.000Z", title: "Original" });
    db.prepare("UPDATE articles SET auto_summary = 'Its summary.', translated_title = '訳したタイトル', full_content_text = 'The whole page.' WHERE id = ?").run(summarized);

    const [first, second] = digestArticles(db, period);
    expect(first).toEqual({ id: plain, categoryId: null, origin: "feed", title: "Plain", importance: null, text: "x".repeat(300) });
    expect(second).toMatchObject({ id: summarized, title: "訳したタイトル", text: "Its summary." });
  });

  it("leaves out the articles of a disabled category", () => {
    const db = createTestDb();
    const off = createCategory(db, { name: "Off", kind: "news" }, clock);
    generated(db, off.id);
    seedFeedArticle(db, seedFeed(db, { categoryId: off.id }), { at: "2026-03-01T05:00:00.000Z" });
    updateCategory(db, off.id, { enabled: false });
    expect(digestArticles(db, period)).toEqual([]);
  });

  it("takes at most 200 articles, the generated ones first", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const feed = seedFeed(db, { categoryId: category.id });
    for (let i = 0; i < 30; i += 1) generated(db, category.id);
    for (let i = 0; i < 400; i += 1) seedFeedArticle(db, feed, { at: new Date(Date.parse("2026-03-01T00:00:00.000Z") + i * 60_000).toISOString() });

    const articles = digestArticles(db, period);
    expect(articles).toHaveLength(DIGEST_MAX_ARTICLES);
    expect(articles.slice(0, 30).every((article) => article.origin === "generated")).toBe(true);
    // The newest 170 of the feed articles: the last stored is the first after the generated ones.
    expect(articles[30]!.id).toBeGreaterThan(articles[199]!.id);
  });
});

describe("stored digests", () => {
  it("are listed newest first, and one comes with the source articles that are still stored", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const kept = generated(db, category.id, { title: "Kept" });
    const feedArticle = seedFeedArticle(db, seedFeed(db, { categoryId: category.id }), { title: "Original" });
    db.prepare("UPDATE articles SET translated_title = '訳' WHERE id = ?").run(feedArticle);
    const morning = store(db, "2026-02-28T19:00:00.000Z");
    const evening = store(db, NOW, {
      sections: [{ categoryId: category.id, categoryName: "Tech", lines: [{ text: "One.", articleIds: [kept, 9999] }, { text: "Two.", articleIds: [feedArticle] }] }],
    });

    expect(listDigests(db).map((digest) => digest.id)).toEqual([evening, morning]);
    expect(listDigests(db, { limit: 1 })).toHaveLength(1);
    const digest = getDigest(db, evening);
    expect(digest.sections[0]!.lines[0]!.articleIds).toEqual([kept, 9999]);
    expect(digest.articles).toEqual([
      { id: kept, title: "Kept", origin: "generated" },
      { id: feedArticle, title: "訳", origin: "feed" },
    ]);
    expect(() => getDigest(db, 12345)).toThrow(expect.objectContaining({ code: "not_found" }));
  });

  it("keep where the text speaks of an article, and give a line stored without links none", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const linked = generated(db, category.id, { title: "Linked" });
    const id = store(db, NOW, {
      executiveSummary: "A fix was released.",
      executiveLinks: [{ start: 2, end: 5, articleId: linked }],
      sections: [{ categoryId: category.id, categoryName: "Tech", lines: [{ text: "One.", articleIds: [] }] }],
    });

    const digest = getDigest(db, id);
    expect(digest.executiveLinks).toEqual([{ start: 2, end: 5, articleId: linked }]);
    expect(digest.sections[0]!.lines).toEqual([{ text: "One.", articleIds: [], links: [] }]);
    // An article only the executive summary links to is among the stored articles.
    expect(digest.articles).toEqual([{ id: linked, title: "Linked", origin: "generated" }]);
  });

  it("keep the target of a list digest, and the digests of a period can be listed alone", () => {
    const db = createTestDb();
    const morning = store(db, "2026-02-28T19:00:00.000Z");
    const list = store(db, NOW, { trigger: "list", target: { type: "mention", label: "名前：OpenAI" } });

    expect(listDigests(db).map((digest) => [digest.id, digest.target])).toEqual([
      [list, { type: "mention", label: "名前：OpenAI" }],
      [morning, null],
    ]);
    expect(listDigests(db, { kind: "period" }).map((digest) => digest.id)).toEqual([morning]);
    expect(getDigest(db, list)).toMatchObject({ trigger: "list", target: { type: "mention", label: "名前：OpenAI" } });
  });
});

describe("the articles of a list a digest is made from", () => {
  it("takes the starred articles newest first, as the starred list has them, at most 200", () => {
    const db = createTestDb();
    const feed = seedFeed(db, { categoryId: null });
    const older = seedFeedArticle(db, feed, { at: "2026-02-01T00:00:00.000Z", starred: true, title: "Older" });
    const newer = seedFeedArticle(db, feed, { at: "2026-02-20T00:00:00.000Z", starred: true, title: "Newer", body: "y".repeat(500) });
    seedFeedArticle(db, feed, { at: "2026-02-25T00:00:00.000Z", title: "Not starred" });

    const { articles, target, period } = listDigestArticles(db, { type: "starred" }, NOW);
    expect(target).toEqual({ type: "starred", label: "スター" });
    expect(period).toEqual({ start: "2026-02-01T00:00:00.000Z", end: "2026-02-20T00:00:00.000Z" });
    expect(articles.map((article) => article.id)).toEqual([newer, older]);
    expect(articles[0]).toEqual({ id: newer, categoryId: null, origin: "feed", title: "Newer", importance: null, text: "y".repeat(300) });

    for (let i = 0; i < 210; i += 1) seedFeedArticle(db, feed, { at: new Date(Date.parse("2026-02-21T00:00:00.000Z") + i * 60_000).toISOString(), starred: true });
    const many = listDigestArticles(db, { type: "starred" }, NOW).articles;
    expect(many).toHaveLength(DIGEST_MAX_ARTICLES);
    expect(many.map((article) => article.id)).not.toContain(older);
  });

  it("takes the articles of a name, generated ones with their summary and importance", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const article = generated(db, category.id, { importance: 4, title: "About OpenAI" });
    const feedArticle = seedFeedArticle(db, seedFeed(db, { categoryId: category.id }), { at: "2026-02-01T00:00:00.000Z" });
    generated(db, category.id, { title: "Elsewhere" });
    for (const id of [article, feedArticle]) replaceMentions(db, id, [{ name: "OpenAI", kind: "organization" }]);

    const { articles, target } = listDigestArticles(db, { type: "mention", name: " OpenAI " }, NOW);
    expect(target.label).toBe("名前：OpenAI");
    expect(articles.map((entry) => entry.id)).toEqual([article, feedArticle]);
    expect(articles[0]).toEqual({ id: article, categoryId: category.id, origin: "generated", title: "About OpenAI", importance: 4, text: "The summary." });
  });

  it("takes the results of a search with its narrowing, and says the narrowing in the label", () => {
    const db = createTestDb();
    const tech = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const feed = seedFeed(db, { categoryId: tech.id });
    const unread = seedFeedArticle(db, feed, { title: "Semiconductor news" });
    seedFeedArticle(db, feed, { title: "Semiconductor old", isRead: true });
    seedFeedArticle(db, feed, { title: "Something else" });

    const all = listDigestArticles(db, { type: "search", q: "semiconductor" }, NOW);
    expect(all.target.label).toBe("検索：semiconductor");
    expect(all.articles).toHaveLength(2);
    const narrowed = listDigestArticles(db, { type: "search", q: "semiconductor", category: tech.id, unread: true }, NOW);
    expect(narrowed.target.label).toBe("検索：semiconductor（カテゴリ：Tech、未読だけ）");
    expect(narrowed.articles.map((entry) => entry.id)).toEqual([unread]);
    const byFeed = listDigestArticles(db, { type: "search", q: "semiconductor", feed }, NOW);
    expect(byFeed.target.label).toMatch(/^検索：semiconductor（フィード：.+）$/);
  });
});

describe("opening a digest", () => {
  it("records when it was first opened, and keeps that time", () => {
    const db = createTestDb();
    const id = store(db, NOW);
    expect(listDigests(db)[0]!.openedAt).toBeNull();

    expect(recordDigestOpened(db, id, "2026-03-01T08:00:00.000Z")).toBe("2026-03-01T08:00:00.000Z");
    expect(recordDigestOpened(db, id, "2026-03-01T09:00:00.000Z")).toBe("2026-03-01T08:00:00.000Z");
    expect(getDigest(db, id).openedAt).toBe("2026-03-01T08:00:00.000Z");
    expect(() => recordDigestOpened(db, 999, NOW)).toThrow(expect.objectContaining({ code: "not_found" }));
  });
});

describe("marking the period of a digest as read", () => {
  const unread = (db: Database) =>
    db
      .prepare("SELECT id FROM articles WHERE is_read = 0 ORDER BY id")
      .all()
      .map((row) => Number(row.id));

  it("marks the unread articles the digest took, and leaves those outside its period", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const feed = seedFeed(db, { categoryId: category.id });
    const inside = generated(db, category.id, { at: "2026-03-01T06:00:00.000Z" });
    const before = generated(db, category.id, { at: "2026-02-28T12:00:00.000Z" });
    const after = generated(db, category.id, { at: "2026-03-01T07:30:00.000Z" });
    const delivered = seedFeedArticle(db, feed, { at: "2026-03-01T05:00:00.000Z" });
    // Published long ago and delivered in the period: what counts is when it was stored, as for the digest.
    const late = seedFeedArticle(db, feed, { at: "2026-01-01T00:00:00.000Z", storedAt: "2026-03-01T06:00:00.000Z" });
    const old = seedFeedArticle(db, feed, { at: "2026-02-28T12:00:00.000Z" });
    const id = store(db, NOW);

    expect(markDigestPeriodRead(db, id, "2026-03-01T08:00:00.000Z")).toEqual([inside, delivered, late].sort((a, b) => a - b));
    expect(unread(db)).toEqual([before, after, old].sort((a, b) => a - b));
    expect(db.prepare("SELECT read_at FROM articles WHERE id = ?").get(inside)).toEqual({ read_at: "2026-03-01T08:00:00.000Z" });
    // Nothing is left to mark.
    expect(markDigestPeriodRead(db, id, "2026-03-01T08:05:00.000Z")).toEqual([]);
  });

  it("leaves an article unread that was revised after the period", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const story = generated(db, category.id, { at: "2026-03-01T06:00:00.000Z" });
    const id = store(db, NOW);
    db.prepare("UPDATE articles SET updated_at = '2026-03-01T07:30:00.000Z' WHERE id = ?").run(story);

    expect(markDigestPeriodRead(db, id, "2026-03-01T08:00:00.000Z")).toEqual([]);
  });

  it("leaves what filters hide and the articles of a disabled category, and marks hidden duplicates with the article kept", () => {
    const db = createTestDb();
    const category = createCategory(db, { name: "Tech", kind: "news" }, clock);
    const off = createCategory(db, { name: "Off", kind: "news" }, clock);
    const feed = seedFeed(db, { categoryId: category.id });
    const kept = seedFeedArticle(db, feed, { at: "2026-03-01T05:00:00.000Z", title: "Kept" });
    // Stored before the period, and read with the article it is a duplicate of.
    const duplicate = seedFeedArticle(db, feed, { at: "2026-02-28T12:00:00.000Z", title: "A duplicate", duplicateOf: kept });
    const hidden = seedFeedArticle(db, feed, { at: "2026-03-01T04:00:00.000Z", title: "Hidden by a filter" });
    const disabled = generated(db, off.id);
    updateCategory(db, off.id, { enabled: false });
    createFilter(db, { action: "hide", scope: { type: "all" }, conditions: [{ fields: ["title"], match: "contains", value: "Hidden" }] }, clock);
    const id = store(db, NOW);

    expect(markDigestPeriodRead(db, id, "2026-03-01T08:00:00.000Z")).toEqual([kept, duplicate].sort((a, b) => a - b));
    expect(unread(db)).toEqual([hidden, disabled].sort((a, b) => a - b));
  });

  it("refuses a digest made of a list, and one that does not exist", () => {
    const db = createTestDb();
    const list = store(db, NOW, { trigger: "list", target: { type: "starred", label: "スター" } });
    expect(() => markDigestPeriodRead(db, list, NOW)).toThrow(expect.objectContaining({ code: "invalid" }));
    expect(() => markDigestPeriodRead(db, 999, NOW)).toThrow(expect.objectContaining({ code: "not_found" }));
  });
});
