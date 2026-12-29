import { parseConfig, webhookDestination, webhookSignature } from "@smarternews/core";
import { describe, expect, it } from "vitest";
import { testServer } from "./testing.ts";

const FEED = "https://status.example.org/feed.xml";
const HOOK = "https://hooks.example.net/in";
const MINUTE = 60_000;

function rss(items: Array<{ key: string; title: string }>): string {
  const body = items
    .map(
      (item) =>
        `<item><title>${item.title}</title><guid>${item.key}</guid><link>https://status.example.org/${item.key}</link>` +
        `<description>Details of ${item.key}.</description><author>ops@example.org (Ops)</author><pubDate>Sun, 01 Mar 2026 11:00:00 GMT</pubDate></item>`,
    )
    .join("");
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Status</title>${body}</channel></rss>`;
}

const title = (value: string) => ({ fields: ["title"], match: "contains", value });

/** A server with a feed of two articles, and a rule that sends titles with "outage" to the webhook. */
async function setup(webhook: { url: string; secret?: string } | null = { url: HOOK }, answer: () => Response = () => new Response("ok")) {
  const s = testServer("2026-03-01T12:00:00.000Z", webhook === null ? {} : { webhook });
  s.site.set(HOOK, answer);
  s.site.set(FEED, rss([{ key: "a", title: "old outage" }, { key: "b", title: "maintenance" }]));
  const feed = await (await s.post("/api/v1/feeds", { url: FEED })).json();
  const rule = await (await s.post("/api/v1/rules", { scope: { type: "all" }, conditions: [title("outage")], actions: ["webhook"] })).json();
  const arrive = async (...items: Array<{ key: string; title: string }>) => {
    s.site.set(FEED, rss([...items, { key: "a", title: "old outage" }, { key: "b", title: "maintenance" }]));
    await s.post(`/api/v1/feeds/${feed.id}/fetch`);
  };
  const sent = () => s.site.requests.filter((request) => request.url === HOOK);
  const send = async () => {
    s.webhooks.tick();
    await s.webhooks.idle();
  };
  const status = async () => await (await s.get("/api/v1/webhook")).json();
  return { s, feed, rule, arrive, sent, send, status };
}

describe("the webhook action of a rule", () => {
  it("is an action a rule can have, listed after the others", async () => {
    const { s, rule } = await setup();
    expect(rule.actions).toEqual(["webhook"]);
    const changed = await (await s.patch(`/api/v1/rules/${rule.id}`, { actions: ["webhook", "star"] })).json();
    expect(changed.actions).toEqual(["star", "webhook"]);
  });

  it("sends a newly stored article the rule meets, once, and nothing stored before or not met", async () => {
    const { s, feed, arrive, sent, send, status } = await setup();
    await arrive({ key: "c", title: "new outage" }, { key: "d", title: "release notes" });
    // Storing never waits for the receiver: nothing is sent until the worker looks.
    expect(sent()).toEqual([]);
    expect((await status()).waiting).toBe(1);

    await send();

    expect(sent()).toHaveLength(1);
    const [request] = sent();
    expect(request!.method).toBe("POST");
    expect(request!.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(request!.headers["x-smarternews-event"]).toBe("rule.matched");
    expect(request!.headers).not.toHaveProperty("x-smarternews-signature");
    const body = JSON.parse(request!.body!);
    expect(body).toEqual({
      event: "rule.matched",
      sentAt: s.clock().toISOString(),
      article: {
        id: expect.any(Number),
        title: "new outage",
        url: "https://status.example.org/c",
        author: expect.any(String),
        publishedAt: "2026-03-01T11:00:00.000Z",
        excerpt: "Details of c.",
        feed: { id: feed.id, title: "Status", url: FEED },
        categoryId: null,
      },
    });
    expect(request!.headers["x-smarternews-delivery"]).toBe(String(body.article.id));

    await send();
    expect(sent()).toHaveLength(1);
    expect(await status()).toMatchObject({
      configured: true,
      host: "hooks.example.net",
      signed: false,
      waiting: 0,
      failed: 0,
      recent: [{ articleId: body.article.id, title: "new outage", state: "delivered", attempts: 1, lastError: null }],
    });
  });

  it("signs the body with the secret, and never answers the address or the secret", async () => {
    const { s, arrive, sent, send, status } = await setup({ url: `${HOOK}?key=path-secret`, secret: "s3cret" });
    await arrive({ key: "c", title: "new outage" });
    await send();

    void sent;
    const request = s.site.requests.find((each) => each.url === `${HOOK}?key=path-secret`)!;
    expect(request.headers["x-smarternews-signature"]).toBe(webhookSignature("s3cret", request.body!));
    expect(request.headers["x-smarternews-signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
    const answered = JSON.stringify(await status());
    expect(answered).not.toContain("s3cret");
    expect(answered).not.toContain("path-secret");
    expect((await status()).signed).toBe(true);
  });

  it("tries again after 1, 5 and 30 minutes, then gives up and says why", async () => {
    let healthy = false;
    const { s, arrive, sent, send, status } = await setup({ url: HOOK }, () => new Response("secret words of the receiver", { status: healthy ? 200 : 503 }));
    await arrive({ key: "c", title: "new outage" });

    await send();
    expect(sent()).toHaveLength(1);
    expect((await status()).recent[0]).toMatchObject({ state: "waiting", attempts: 1, lastError: "HTTP status 503" });
    // Not before its time.
    s.clock.advance(MINUTE - 1000);
    await send();
    expect(sent()).toHaveLength(1);
    s.clock.advance(1000);
    await send();
    expect(sent()).toHaveLength(2);
    s.clock.advance(5 * MINUTE);
    await send();
    expect(sent()).toHaveLength(3);
    s.clock.advance(30 * MINUTE);
    await send();
    expect(sent()).toHaveLength(4);

    const after = await status();
    expect(after).toMatchObject({ waiting: 0, failed: 1 });
    expect(after.recent[0]).toMatchObject({ state: "failed", attempts: 4, lastError: "HTTP status 503" });
    expect(JSON.stringify(after)).not.toContain("secret words");
    // Given up: a receiver that works again gets nothing more of it.
    healthy = true;
    s.clock.advance(60 * MINUTE);
    await send();
    expect(sent()).toHaveLength(4);
  });

  it("delivers on a later attempt once the receiver answers", async () => {
    let healthy = false;
    const { s, arrive, sent, send, status } = await setup({ url: HOOK }, () => new Response(null, { status: healthy ? 204 : 500 }));
    await arrive({ key: "c", title: "new outage" });
    await send();
    healthy = true;
    s.clock.advance(MINUTE);
    await send();
    expect(sent()).toHaveLength(2);
    expect((await status()).recent[0]).toMatchObject({ state: "delivered", attempts: 2, lastError: null });
  });

  it("does not follow a redirect", async () => {
    const { s, arrive, send, status } = await setup({ url: HOOK }, () => new Response(null, { status: 302, headers: { location: "https://elsewhere.example.com/in" } }));
    await arrive({ key: "c", title: "new outage" });
    await send();
    expect(s.site.requests.map((request) => request.url)).not.toContain("https://elsewhere.example.com/in");
    expect((await status()).recent[0].lastError).toBe("redirect (HTTP status 302) not followed");
  });

  it("leaves alone what the rule also marked read only in that it still sends it, and sends nothing a filter hides", async () => {
    const { s, rule, arrive, sent, send } = await setup();
    await s.patch(`/api/v1/rules/${rule.id}`, { actions: ["read", "webhook"] });
    expect((await s.post("/api/v1/filters", { action: "hide", scope: { type: "all" }, conditions: [title("hidden")] })).status).toBe(201);
    await arrive({ key: "c", title: "new outage" }, { key: "e", title: "hidden outage" });
    await send();
    expect(sent().map((request) => JSON.parse(request.body!).article.title)).toEqual(["new outage"]);
  });

  it("sends nothing without a webhook in the configuration, and says that it is not configured", async () => {
    const { s, arrive, send, status } = await setup(null);
    const before = s.site.requests.length;
    await arrive({ key: "c", title: "new outage" });
    await send();

    expect(s.site.requests.slice(before).filter((request) => request.method !== "GET")).toEqual([]);
    expect(await status()).toMatchObject({
      configured: false,
      host: null,
      waiting: 0,
      failed: 1,
      recent: [{ title: "new outage", state: "failed", attempts: 0, lastError: "not configured" }],
    });
  });

  it("does not send what waited for more than a day, and forgets a request after seven days", async () => {
    const { s, arrive, sent, send, status } = await setup();
    await arrive({ key: "c", title: "new outage" });
    s.clock.advance(25 * 60 * MINUTE);
    await send();
    expect(sent()).toEqual([]);
    expect((await status()).recent[0]).toMatchObject({ state: "failed", lastError: "too old to send" });

    s.clock.advance(7 * 24 * 60 * MINUTE);
    await send();
    expect((await status()).recent).toEqual([]);
  });

  it("cannot be given an address through the API", async () => {
    const { s } = await setup();
    expect((await s.post("/api/v1/webhook", { url: "https://elsewhere.example.com/in" })).status).toBe(404);
    expect((await s.patch("/api/v1/webhook", { url: "https://elsewhere.example.com/in" })).status).toBe(404);
    expect((await s.put("/api/v1/webhook", { url: "https://elsewhere.example.com/in" })).status).toBe(404);
    expect((await s.get("/api/v1/webhook", null)).status).toBe(401);
  });
});

describe("the webhook of the configuration file", () => {
  it("is off unless config.yaml names an address, and takes http and https only", () => {
    expect(webhookDestination(parseConfig(null), {})).toBeNull();
    expect(webhookDestination(parseConfig("webhook:\n  url: https://hooks.example.net/in\n"), {})).toEqual({ url: "https://hooks.example.net/in", secret: null, timeoutMs: 10_000 });
    expect(() => parseConfig("webhook:\n  url: file:///etc/passwd\n")).toThrow(/webhook\.url/);
    expect(() => parseConfig("webhook:\n  url: https://user:pass@hooks.example.net/in\n")).toThrow(/webhook\.url/);
    expect(() => parseConfig("webhook:\n  url: https://hooks.example.net/in\n  secret: abc\n")).toThrow(/webhook/);
  });

  it("reads the secret from the environment, and refuses to start when the named variable is not set", () => {
    const config = parseConfig("webhook:\n  url: https://hooks.example.net/in\n  secretEnv: HOOK_SECRET\n");
    expect(webhookDestination(config, { HOOK_SECRET: " abc " })?.secret).toBe("abc");
    expect(() => webhookDestination(config, {})).toThrow(/HOOK_SECRET/);
  });
});
