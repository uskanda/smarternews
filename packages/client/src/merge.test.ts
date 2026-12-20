import type { ArticleSummary } from "@smarternews/core/api";
import { describe, expect, it } from "vitest";
import { holdArrivals, mergeKept, sortKeyFor } from "./merge.ts";

const item = (id: number, updatedAt: string, isRead = false): ArticleSummary =>
  ({ id, updatedAt, isRead, title: `Article ${id}` }) as ArticleSummary;

describe("mergeKept", () => {
  it("puts an article the user just read back into a list that no longer returns it", () => {
    const fetched = [item(3, "2026-03-01T12:02:00Z"), item(1, "2026-03-01T12:00:00Z")];
    const kept = [item(2, "2026-03-01T12:01:00Z", true)];
    expect(mergeKept(fetched, kept).map((entry) => entry.id)).toEqual([3, 2, 1]);
  });

  it("shows the read state and the star of the kept copy on the row the list still returns", () => {
    const fetched = [{ ...item(2, "2026-03-01T12:01:00Z", false), starred: false, translatedTitle: "訳した見出し" }];
    const kept = [{ ...item(2, "2026-03-01T12:01:00Z", true), starred: true, translatedTitle: null }];
    expect(mergeKept(fetched, kept)).toEqual([{ ...item(2, "2026-03-01T12:01:00Z", true), starred: true, translatedTitle: "訳した見出し" }]);
  });

  it("uses the row the list returns as it is when it was updated after the kept copy: a follow-up shows unread", () => {
    const fetched = [{ ...item(2, "2026-03-01T13:00:00Z", false), title: "Follow-up", starred: false }];
    const kept = [{ ...item(2, "2026-03-01T12:01:00Z", true), starred: true }];
    expect(mergeKept(fetched, kept)).toEqual(fetched);
  });

  it("orders articles with the same update time by identifier, newest first", () => {
    const fetched = [item(5, "2026-03-01T12:00:00Z"), item(3, "2026-03-01T12:00:00Z")];
    const kept = [item(4, "2026-03-01T12:00:00Z", true)];
    expect(mergeKept(fetched, kept).map((entry) => entry.id)).toEqual([5, 4, 3]);
  });

  it("returns the fetched list unchanged when nothing is kept", () => {
    const fetched = [item(2, "2026-03-01T12:01:00Z"), item(1, "2026-03-01T12:00:00Z")];
    expect(mergeKept(fetched, [])).toEqual(fetched);
  });

  it("orders by the key it is given, keeping an article put back to unread where it was", () => {
    const read = (id: number, readAt: string | null) => ({ ...item(id, "2026-03-01T00:00:00Z", readAt !== null), readAt });
    const fetched = [read(3, "2026-03-01T12:03:00Z"), read(1, "2026-03-01T12:01:00Z")];
    // Article 2 was read at 12:02 and put back to unread: the server no longer lists it, the kept copy keeps the time.
    const kept = [{ ...read(2, "2026-03-01T12:02:00Z"), isRead: false }];
    const merged = mergeKept(fetched, kept, (entry) => entry.readAt ?? "");
    expect(merged.map((entry) => entry.id)).toEqual([3, 2, 1]);
    expect(merged[1]).toMatchObject({ isRead: false, readAt: "2026-03-01T12:02:00Z" });
  });

  it("orders an article the list still returns by the read time the list gives it", () => {
    const read = (id: number, readAt: string) => ({ ...item(id, "2026-03-01T00:00:00Z", true), readAt });
    // Article 1 was kept when read at 12:01, and read again at 12:04: the list has the later time.
    const fetched = [read(1, "2026-03-01T12:04:00Z"), read(3, "2026-03-01T12:03:00Z")];
    const kept = [read(1, "2026-03-01T12:01:00Z")];
    const merged = mergeKept(fetched, kept, (entry) => entry.readAt ?? "");
    expect(merged.map((entry) => entry.id)).toEqual([1, 3]);
    expect(merged[0]).toMatchObject({ readAt: "2026-03-01T12:04:00Z" });
  });

  it("orders the recently read articles by read time, and every other list by update", () => {
    const entry = { ...item(1, "2026-03-01T12:00:00Z"), readAt: "2026-03-02T08:00:00Z" };
    expect(sortKeyFor({ type: "recentlyRead" })(entry)).toBe("2026-03-02T08:00:00Z");
    expect(sortKeyFor({ type: "unread" })(entry)).toBe("2026-03-01T12:00:00Z");
  });

  it("orders the starred articles by star time in that order, and by update otherwise", () => {
    const entry = { ...item(1, "2026-03-01T12:00:00Z"), starredAt: "2026-03-03T08:00:00Z" };
    expect(sortKeyFor({ type: "starred" }, "starred")(entry)).toBe("2026-03-03T08:00:00Z");
    expect(sortKeyFor({ type: "starred" }, "newest")(entry)).toBe("2026-03-01T12:00:00Z");
    expect(sortKeyFor({ type: "starred" }, "starred")({ ...entry, starredAt: null })).toBe("");
  });
});

describe("mergeKept by relevance", () => {
  it("puts an article read during the visit back in its place by the time the relevance order sorts by", () => {
    const ranked = (id: number, updatedAt: string, rankAt: string, isRead = false) => ({ ...item(id, updatedAt, isRead), rankAt });
    const fetched = [ranked(3, "2026-03-01T10:00:00Z", "2026-03-03T10:00:00Z"), ranked(1, "2026-03-01T12:00:00Z", "2026-03-01T12:00:00Z")];
    const kept = [ranked(2, "2026-03-01T08:00:00Z", "2026-03-02T08:00:00Z", true)];
    expect(mergeKept(fetched, kept, undefined, "relevance").map((entry) => entry.id)).toEqual([3, 2, 1]);
    expect(mergeKept(fetched, kept).map((entry) => entry.id)).toEqual([1, 3, 2]);
  });
});

describe("mergeKept oldest first", () => {
  it("puts an article read during the visit back in its place among the oldest first", () => {
    const fetched = [item(1, "2026-03-01T12:00:00Z"), item(3, "2026-03-01T12:02:00Z"), item(5, "2026-03-01T12:02:00Z")];
    const kept = [item(2, "2026-03-01T12:01:00Z", true), item(4, "2026-03-01T12:02:00Z", true)];
    expect(mergeKept(fetched, kept, undefined, "oldest").map((entry) => entry.id)).toEqual([1, 2, 3, 4, 5]);
    expect(mergeKept(fetched, kept).map((entry) => entry.id)).toEqual([5, 4, 3, 2, 1]);
  });
});

describe("holdArrivals", () => {
  const ids = (rows: ArticleSummary[]) => rows.map((entry) => entry.id);
  const at = (minute: number) => `2026-03-01T12:${String(minute).padStart(2, "0")}:00Z`;

  it("holds back a row that arrives above the rows shown, and shows the rows shown as they come", () => {
    const fetched = [item(4, at(4)), item(3, at(3)), item(2, at(2)), item(1, at(1))];
    const result = holdArrivals(fetched, new Set([3, 2, 1]));
    expect(ids(result.shown)).toEqual([3, 2, 1]);
    expect(result.held).toEqual([4]);
  });

  it("holds back a row that arrives between two rows shown", () => {
    const fetched = [item(5, at(5)), item(4, at(4)), item(3, at(3)), item(1, at(1))];
    const result = holdArrivals(fetched, new Set([5, 3, 1]));
    expect(ids(result.shown)).toEqual([5, 3, 1]);
    expect(result.held).toEqual([4]);
  });

  it("shows at once a row below the last row shown, as the next page brings it", () => {
    const fetched = [item(3, at(3)), item(2, at(2)), item(1, at(1))];
    const result = holdArrivals(fetched, new Set([3]));
    expect(ids(result.shown)).toEqual([3, 2, 1]);
    expect(result.held).toEqual([]);
  });

  it("lets a row shown before leave the list", () => {
    const fetched = [item(4, at(4)), item(1, at(1))];
    const result = holdArrivals(fetched, new Set([2, 1]));
    expect(ids(result.shown)).toEqual([1]);
    expect(result.held).toEqual([4]);
  });

  it("holds back every row that arrives in a list shown empty", () => {
    const fetched = [item(2, at(2)), item(1, at(1))];
    const result = holdArrivals(fetched, new Set());
    expect(ids(result.shown)).toEqual([]);
    expect(result.held).toEqual([2, 1]);
  });

  it("never holds the row of the article being read", () => {
    const fetched = [item(4, at(4)), item(3, at(3)), item(2, at(2))];
    const result = holdArrivals(fetched, new Set([2]), 3);
    expect(ids(result.shown)).toEqual([3, 2]);
    expect(result.held).toEqual([4]);
  });

  it("returns the very rows it got when nothing is held, so that what is drawn from them is not drawn again", () => {
    const fetched = [item(2, at(2)), item(1, at(1))];
    expect(holdArrivals(fetched, new Set([2, 1])).shown).toBe(fetched);
  });
});
