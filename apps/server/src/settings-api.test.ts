import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { createRun, resolvePricing } from "@smarternews/core";
import { usageSchema } from "@smarternews/core/api";
import { API_TOKEN, FEED_TOKEN, testServer } from "./testing.ts";

describe("categories", () => {
  it("creates a category with defaults and lists it", async () => {
    const s = testServer();
    const created = await s.post("/api/v1/categories", { name: "Security", kind: "news" });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ slug: "security", schedule: ["05:00"], minImportance: 3, maxArticlesPerRun: 5, windowHours: 24 });
    expect(await (await s.get("/api/v1/categories")).json()).toHaveLength(1);
  });

  it("answers 400 with the field and the reason for a value out of range, and changes nothing", async () => {
    const s = testServer();
    const category = s.category();
    const response = await s.patch(`/api/v1/categories/${category.id}`, { minImportance: 9, name: "Renamed" });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid_input");
    expect(body.error.fields).toEqual([{ path: "minImportance", message: expect.stringMatching(/5/), code: "too_big", maximum: 5, unit: "number" }]);
    expect((await (await s.get(`/api/v1/categories/${category.id}`)).json()).name).toBe("Security");
  });

  it("names the kind of refusal and its bound, for the apps to say it in their own words", async () => {
    const s = testServer();
    const category = s.category();
    const response = await s.patch(`/api/v1/categories/${category.id}`, { maxArticlesPerRun: 51 });
    expect(response.status).toBe(400);
    expect((await response.json()).error.fields).toEqual([expect.objectContaining({ path: "maxArticlesPerRun", code: "too_big", maximum: 50, unit: "number" })]);
  });

  it("calls a time zone it does not know by its own kind", async () => {
    const s = testServer();
    const response = await s.patch("/api/v1/settings", { timeZone: "Mars/Olympus" });
    expect(response.status).toBe(400);
    expect((await response.json()).error.fields).toEqual([expect.objectContaining({ path: "timeZone", code: "unknown_time_zone" })]);
  });

  it("answers 409 for a slug that is taken", async () => {
    const s = testServer();
    await s.post("/api/v1/categories", { name: "Security", slug: "security", kind: "news" });
    const response = await s.post("/api/v1/categories", { name: "Other", slug: "security", kind: "news" });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("conflict");
  });

  it("answers 400 for the reserved kind and says it is not available yet", async () => {
    const s = testServer();
    const response = await s.post("/api/v1/categories", { name: "Weather", kind: "status" });
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("not available yet");
  });

  it("deletes a category together with its articles", async () => {
    const s = testServer();
    const category = s.category();
    for (let index = 0; index < 3; index += 1) s.article(category.id);

    expect((await s.delete(`/api/v1/categories/${category.id}`)).status).toBe(204);

    expect((await (await s.get("/api/v1/articles")).json()).items).toEqual([]);
    expect((await s.get(`/api/v1/categories/${category.id}`)).status).toBe(404);
  });

  it("answers 400 for a body that is not JSON", async () => {
    const s = testServer();
    const response = await s.app.request("/api/v1/categories", {
      method: "POST",
      headers: { authorization: `Bearer ${API_TOKEN}`, "content-type": "application/json" },
      body: "{not json",
    });
    expect(response.status).toBe(400);
  });
});

describe("topics", () => {
  it("adds a topic and lists it with its interpretation state and sources", async () => {
    const s = testServer();
    const category = s.category();
    const created = await s.post(`/api/v1/categories/${category.id}/topics`, { text: "Exploited vulnerabilities" });
    expect(created.status).toBe(201);

    const topics = await (await s.get(`/api/v1/categories/${category.id}/topics`)).json();

    expect(topics).toMatchObject([
      { text: "Exploited vulnerabilities", enabled: true, interpreted: false, sources: { feeds: [], newsSearch: false, llmSearch: false } },
    ]);
  });

  it("changes a topic's sources and search queries", async () => {
    const s = testServer();
    const category = s.category();
    const topic = await (await s.post(`/api/v1/categories/${category.id}/topics`, { text: "Rust" })).json();

    const updated = await (
      await s.patch(`/api/v1/topics/${topic.id}`, { sources: { feeds: ["https://example.org/feed.xml"], llmSearch: true }, queries: ["rust release"] })
    ).json();

    expect(updated).toMatchObject({
      queries: ["rust release"],
      sources: { feeds: ["https://example.org/feed.xml"], newsSearch: false, llmSearch: true },
      sourcesSetByUser: true,
    });
  });

  it("asks for a new interpretation on request", async () => {
    const s = testServer();
    const category = s.category();
    const topic = await (
      await s.post(`/api/v1/categories/${category.id}/topics`, { text: "Rust", interpretation: { queries: ["rust"], criteria: "c" } })
    ).json();
    expect(topic.interpreted).toBe(true);

    const response = await s.post(`/api/v1/topics/${topic.id}/interpret`);

    expect((await response.json()).interpreted).toBe(false);
  });

  it("refuses a feed address that is not a web address", async () => {
    const s = testServer();
    const category = s.category();
    const response = await s.post(`/api/v1/categories/${category.id}/topics`, { text: "x", sources: { feeds: ["file:///etc/passwd"] } });
    expect(response.status).toBe(400);
  });

  it("answers 404 for a topic or category that does not exist", async () => {
    const s = testServer();
    expect((await s.get("/api/v1/topics/77")).status).toBe(404);
    expect((await s.post("/api/v1/categories/77/topics", { text: "x" })).status).toBe(404);
    expect((await s.delete("/api/v1/topics/77")).status).toBe(404);
  });

  it("deletes a topic", async () => {
    const s = testServer();
    const category = s.category();
    const topic = await (await s.post(`/api/v1/categories/${category.id}/topics`, { text: "Rust" })).json();
    expect((await s.delete(`/api/v1/topics/${topic.id}`)).status).toBe(204);
    expect(await (await s.get(`/api/v1/categories/${category.id}/topics`)).json()).toEqual([]);
  });
});

describe("settings", () => {
  it("reads and changes the reader information and the global settings", async () => {
    const s = testServer();
    const changed = await s.patch("/api/v1/settings", { readerInfo: "Maintains web services.", outputLanguage: "en" });
    expect(changed.status).toBe(200);
    expect(await (await s.get("/api/v1/settings")).json()).toMatchObject({
      readerInfo: "Maintains web services.",
      outputLanguage: "en",
      search: { language: "ja", region: "JP" },
    });
  });

  it("reads and changes duplicate removal, on by default", async () => {
    const s = testServer();
    expect((await (await s.get("/api/v1/settings")).json()).removeDuplicates).toBe(true);
    expect((await (await s.patch("/api/v1/settings", { removeDuplicates: false })).json()).removeDuplicates).toBe(false);
    expect((await (await s.get("/api/v1/settings")).json()).removeDuplicates).toBe(false);
  });

  it("reads and changes the days after which a feed counts as stale, and refuses 0 and 30.5 with the field", async () => {
    const s = testServer();
    expect((await (await s.get("/api/v1/settings")).json()).staleFeedDays).toBe(60);
    expect((await (await s.patch("/api/v1/settings", { staleFeedDays: 90 })).json()).staleFeedDays).toBe(90);
    for (const days of [0, 30.5]) {
      const response = await s.patch("/api/v1/settings", { staleFeedDays: days });
      expect(response.status).toBe(400);
      expect((await response.json()).error.fields).toEqual([expect.objectContaining({ path: "staleFeedDays" })]);
    }
    expect((await (await s.get("/api/v1/settings")).json()).staleFeedDays).toBe(90);
  });

  it("reads and changes the times a digest is made, and refuses a time that is not HH:MM", async () => {
    const s = testServer();
    expect((await (await s.get("/api/v1/settings")).json()).digestSchedule).toEqual(["07:00", "19:00"]);
    expect((await (await s.patch("/api/v1/settings", { digestSchedule: ["18:00", "06:30"] })).json()).digestSchedule).toEqual(["06:30", "18:00"]);
    const response = await s.patch("/api/v1/settings", { digestSchedule: ["25:00"] });
    expect(response.status).toBe(400);
    expect((await response.json()).error.fields).toEqual([expect.objectContaining({ path: expect.stringContaining("digestSchedule") })]);
    expect((await (await s.get("/api/v1/settings")).json()).digestSchedule).toEqual(["06:30", "18:00"]);
  });

  it("answers 400 for an unknown time zone and keeps the stored settings", async () => {
    const s = testServer();
    await s.patch("/api/v1/settings", { timeZone: "Asia/Tokyo" });
    const response = await s.patch("/api/v1/settings", { timeZone: "Mars/Olympus" });
    expect(response.status).toBe(400);
    expect((await (await s.get("/api/v1/settings")).json()).timeZone).toBe("Asia/Tokyo");
  });
});

describe("settings file", () => {
  it("exports the settings as YAML without any token", async () => {
    const s = testServer();
    const category = s.category();
    await s.post(`/api/v1/categories/${category.id}/topics`, { text: "Exploited vulnerabilities" });

    const response = await s.get("/api/v1/settings/export");

    expect(response.headers.get("content-type")).toContain("yaml");
    const text = await response.text();
    expect(parse(text)).toMatchObject({ version: 1, categories: [{ slug: "security", topics: [{ text: "Exploited vulnerabilities" }] }] });
    expect(text).not.toContain(API_TOKEN);
    expect(text).not.toContain(FEED_TOKEN);
  });

  it("imports a settings file and reports what changed", async () => {
    const s = testServer();
    const response = await s.post(
      "/api/v1/settings/import",
      "version: 1\ncategories:\n  - slug: cars\n    name: Cars\n    kind: news\n    topics:\n      - text: New models\n",
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ categoriesCreated: 1, categoriesUpdated: 0, topicsCreated: 1, topicsUpdated: 0, feedsCreated: 0, feedsUpdated: 0, filtersCreated: 0, rulesCreated: 0, termGroupsCreated: 0, highlightTermsCreated: 0, listViewsUpdated: 0, savedSearchesCreated: 0 });
    expect((await (await s.get("/api/v1/categories")).json())[0].slug).toBe("cars");
  });

  it("answers 400 and names the bad entry of an invalid settings file", async () => {
    const s = testServer();
    const response = await s.post("/api/v1/settings/import", "version: 1\ncategories:\n  - slug: a\n    name: A\n    kind: weather\n");
    expect(response.status).toBe(400);
    expect((await response.json()).error.fields[0].path).toBe("categories.0.kind");
    expect(await (await s.get("/api/v1/categories")).json()).toEqual([]);
  });
});

describe("providers", () => {
  it("shows which provider runs each of the tasks, and no credentials", async () => {
    const s = testServer();
    const body = await (await s.get("/api/v1/providers")).json();
    expect(Object.keys(body.tasks).sort()).toEqual(["answerQuestion", "cluster", "digest", "interpret", "judge", "proposeSelectors", "proposeTopicRewrite", "search", "summarize", "translate", "write"]);
    expect(body.providers[0]).toEqual({ name: "interpret", adapter: "fake", model: "fake", webSearch: true, billable: false, failing: null });
    expect(body).toMatchObject({ llmCallsToday: 0, summariesToday: 0, limits: { llmCallsPerRun: 40, llmCallsPerDay: 300, summariesPerDay: 100 } });
    expect(JSON.stringify(body)).not.toMatch(/key|token|secret/i);
  });

  it("says which provider is failing, since when and with what, once three calls in a row got no answer", async () => {
    const s = testServer("2026-03-01T12:00:00.000Z");
    const call = s.db.prepare("INSERT INTO llm_calls (task, provider, duration_ms, ok, error, created_at) VALUES ('judge', 'judge', 1, 0, ?, ?)");
    for (const minute of ["01", "02", "03"]) call.run("the provider answered with HTTP status 401", `2026-03-01T11:${minute}:00.000Z`);

    const body = await (await s.get("/api/v1/providers")).json();

    const byName = new Map(body.providers.map((provider: { name: string; failing: unknown }) => [provider.name, provider.failing]));
    expect(byName.get("judge")).toEqual({
      calls: 3,
      since: "2026-03-01T11:01:00.000Z",
      lastAt: "2026-03-01T11:03:00.000Z",
      message: "the provider answered with HTTP status 401",
    });
    expect(byName.get("write")).toBeNull();
  });

  it("shows the budget period, what it used by task and by provider, and the calls of unknown cost", async () => {
    const s = testServer("2026-10-25T12:00:00.000Z", {
      pricing: resolvePricing("claude-sonnet-5-5")!,
      budget: { monthlyBudgetUsd: 100, warnRatio: 0.8, resetDay: 10 },
    });
    const seed = s.db.prepare(
      "INSERT INTO llm_calls (task, provider, duration_ms, ok, created_at, cost_usd, billable) VALUES (?, ?, 1, ?, ?, ?, 1)",
    );
    seed.run("judge", "judge", 1, "2026-10-12T00:00:00.000Z", 1.2);
    seed.run("write", "write", 1, "2026-10-13T00:00:00.000Z", 3.4);
    seed.run("judge", "judge", 0, "2026-10-14T00:00:00.000Z", null);
    seed.run("judge", "judge", 0, "2026-10-15T00:00:00.000Z", null);

    const body = await (await s.get("/api/v1/providers")).json();

    expect(body.providers[0]).toMatchObject({ name: "interpret", billable: true });
    expect(body.budget).toMatchObject({ periodStart: "2026-10-10", periodEnd: "2026-11-09", monthlyBudgetUsd: 100, warnRatio: 0.8, unknownCostCalls: 2 });
    expect(body.budget.spentUsd).toBeCloseTo(4.6, 8);
    expect(body.budget.byTask).toMatchObject({ judge: 1.2, write: 3.4, interpret: 0 });
    expect(body.budget.byProvider).toMatchObject({ judge: 1.2, write: 3.4, summarize: 0 });
    expect(JSON.stringify(body)).not.toMatch(/key|token|secret/i);
  });
});

describe("usage", () => {
  it("splits the calls of the budget period by category, outside runs and by UTC day, with the projection", async () => {
    const s = testServer("2026-10-25T12:00:00.000Z", {
      pricing: resolvePricing("claude-sonnet-5-5")!,
      budget: { monthlyBudgetUsd: 100, warnRatio: 0.8, resetDay: 10 },
    });
    const category = s.category("Security");
    const run = createRun(s.db, { categoryId: category.id, trigger: "manual", slot: null }, s.clock);
    const seed = s.db.prepare(
      "INSERT INTO llm_calls (run_id, task, provider, duration_ms, ok, created_at, cost_usd, billable) VALUES (?, ?, ?, 1, 1, ?, ?, 1)",
    );
    seed.run(run.id, "write", "write", "2026-10-12T00:00:00.000Z", 3.1);
    seed.run(null, "summarize", "summarize", "2026-10-13T00:00:00.000Z", 0.0);

    const response = await s.get("/api/v1/usage");
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(usageSchema.parse(body)).toEqual(body);
    expect(body).toMatchObject({
      periodStart: "2026-10-10",
      periodEnd: "2026-11-09",
      billable: true,
      monthlyBudgetUsd: 100,
      spentUsd: 3.1,
      byCategory: [{ categoryId: category.id, name: "Security", calls: 1, costUsd: 3.1, articlesCreated: 0, costPerOpenedUsd: null }],
      outsideRuns: { calls: 1, costUsd: 0, unknownCostCalls: 0 },
      projection: { exceedsBudget: false },
    });
    expect(body.byDay).toHaveLength(16);
    expect(body.byDay[2]).toEqual({ day: "2026-10-12", calls: 1, costUsd: 3.1 });
    expect(body.projection.projectedUsd).toBeCloseTo((3.1 / 15.5) * 31, 8);
  });
});
