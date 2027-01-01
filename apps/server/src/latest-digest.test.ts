import { materialLines, type FakeHandler } from "@smarternews/core/testing";
import { describe, expect, it } from "vitest";
import { API_TOKEN, DIGEST_TOKEN, FEED_TOKEN, testServer } from "./testing.ts";

const PATH = "/digests/latest.json";

/** One line for each listed category, drawn from every article of it. */
const answer: FakeHandler = (request) => {
  const categories = materialLines<{ id: number }>(request.prompt, 0);
  const articles = materialLines<{ id: number; categoryId: number | null }>(request.prompt, 1);
  return {
    executiveSummary: "What happened.",
    sections: categories.map((category) => ({
      categoryId: category.id,
      lines: [{ text: `On ${category.id}.`, articleIds: articles.filter((a) => a.categoryId === category.id).map((a) => a.id) }],
    })),
  };
};

describe("GET /digests/latest.json", () => {
  it("gives the newest digest of a period as one digest is answered, with no failure", async () => {
    const s = testServer("2026-03-01T06:00:00.000Z", { digest: answer });
    const security = s.category("Security");
    s.article(security.id, { title: "Morning story" });
    s.digests.buildNow();
    await s.digests.idle();
    s.clock.set("2026-03-01T18:00:00.000Z");
    const evening = s.article(security.id, { title: "Evening story", body: "The whole body." });
    s.clock.set("2026-03-01T19:00:00.000Z");
    s.digests.buildNow();
    await s.digests.idle();
    const [newest] = (await (await s.get("/api/v1/digests")).json()).items;

    const response = await s.get(PATH, DIGEST_TOKEN);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ ...(await (await s.get(`/api/v1/digests/${newest.id}`)).json()), lastFailure: null });
    expect(JSON.parse(text)).toMatchObject({
      createdAt: "2026-03-01T19:00:00.000Z",
      executiveSummary: "What happened.",
      articles: [{ id: evening, title: "Evening story", origin: "generated" }],
    });
    expect(text).not.toContain("The whole body.");
  });

  it("passes over a digest made of a list, however new", async () => {
    const s = testServer("2026-03-01T06:00:00.000Z", { digest: answer });
    const story = s.article(s.category("Security").id);
    s.digests.buildNow();
    await s.digests.idle();
    s.clock.set("2026-03-01T08:00:00.000Z");
    await s.patch(`/api/v1/articles/${story}`, { starred: true });
    await s.post("/api/v1/digests", { target: { type: "starred" } });
    await s.digests.idle();

    const digest = await (await s.get(PATH, DIGEST_TOKEN)).json();

    expect(digest).toMatchObject({ createdAt: "2026-03-01T06:00:00.000Z", trigger: "manual", target: null });
  });

  it("answers 404 while no digest of a period is stored", async () => {
    const s = testServer("2026-03-01T06:00:00.000Z", { digest: answer });
    const story = s.article(s.category("Security").id);
    await s.patch(`/api/v1/articles/${story}`, { starred: true });
    await s.post("/api/v1/digests", { target: { type: "starred" } });
    await s.digests.idle();

    const response = await s.get(PATH, DIGEST_TOKEN);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });

  it("adds the latest attempt that failed with no digest made since", async () => {
    let down = false;
    const s = testServer("2026-03-01T06:00:00.000Z", {
      digest: (request) => {
        if (down) throw new Error("the provider answered with HTTP status 401");
        return answer(request);
      },
    });
    const security = s.category("Security");
    s.article(security.id);
    s.digests.buildNow();
    await s.digests.idle();
    down = true;
    s.clock.set("2026-03-01T19:00:00.000Z");
    s.article(security.id);
    s.digests.buildNow();
    await s.digests.idle();

    const digest = await (await s.get(PATH, DIGEST_TOKEN)).json();

    expect(digest.createdAt).toBe("2026-03-01T06:00:00.000Z");
    expect(digest.lastFailure).toEqual({ at: "2026-03-01T19:00:00.000Z", message: "the provider answered with HTTP status 401" });
  });

  it("does not record that a reader opened the digest, and calls no model", async () => {
    const s = testServer("2026-03-01T06:00:00.000Z", { digest: answer });
    s.article(s.category("Security").id);
    s.digests.buildNow();
    await s.digests.idle();
    const calls = s.llmRequests.digest.length;
    s.clock.set("2026-03-01T08:00:00.000Z");

    const digest = await (await s.get(PATH, DIGEST_TOKEN)).json();

    expect(digest.openedAt).toBeNull();
    expect((await (await s.get(`/api/v1/digests/${digest.id}`)).json()).openedAt).toBeNull();
    expect(s.llmRequests.digest).toHaveLength(calls);
  });

  it("answers 401 without the digest token: no token, another token, or the token in the query string", async () => {
    const s = testServer("2026-03-01T06:00:00.000Z", { digest: answer });
    s.article(s.category("Security").id);
    s.digests.buildNow();
    await s.digests.idle();

    for (const response of [
      await s.get(PATH, null),
      await s.get(PATH, "wrong-token"),
      await s.get(PATH, API_TOKEN),
      await s.get(PATH, FEED_TOKEN),
      await s.get(`${PATH}?token=${DIGEST_TOKEN}`, null),
    ]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
    }
  });

  it("opens nothing else with the digest token", async () => {
    const s = testServer("2026-03-01T06:00:00.000Z", { digest: answer });
    const category = s.category("Security");
    s.article(category.id);
    s.digests.buildNow();
    await s.digests.idle();
    const [digest] = (await (await s.get("/api/v1/digests")).json()).items;

    expect((await s.get("/api/v1/articles", DIGEST_TOKEN)).status).toBe(401);
    expect((await s.get("/api/v1/digests", DIGEST_TOKEN)).status).toBe(401);
    expect((await s.get(`/api/v1/digests/${digest.id}`, DIGEST_TOKEN)).status).toBe(401);
    expect((await s.post("/api/v1/digests", undefined, DIGEST_TOKEN)).status).toBe(401);
    expect((await s.post(`/api/v1/digests/${digest.id}/open`, undefined, DIGEST_TOKEN)).status).toBe(401);
    expect((await s.patch(`/api/v1/categories/${category.id}`, { name: "Changed" }, DIGEST_TOKEN)).status).toBe(401);
    expect((await s.get(`/rss/all.xml?token=${DIGEST_TOKEN}`, null)).status).toBe(401);
    expect((await s.post(PATH, undefined, DIGEST_TOKEN)).status).toBe(404);
    expect((await (await s.get(`/api/v1/categories/${category.id}`)).json()).name).toBe("Security");
  });
});
