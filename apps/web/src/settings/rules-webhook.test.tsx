import { createRule, insertFeed, listRules, recordWebhookDelivered, recordWebhookFailure, requestWebhookDelivery, type FilterCondition } from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeServer, renderApp } from "../testing/harness.tsx";

const section = (name: string) => screen.findByRole("region", { name });
const title = (value: string): FilterCondition => ({ fields: ["title"], match: "contains", value });
const HOOK = { url: "https://hooks.example.net/in?key=path-secret", secret: "s3cret" };
const AT = "2026-03-01T11:00:00.000Z";

describe("the webhook action in the rule form", () => {
  it("is offered with the other actions, and says where it sends once chosen", async () => {
    const server = makeServer(undefined, { webhook: HOOK });
    const { user } = renderApp({ server, route: "/settings/rules" });
    const form = await section("ルールの追加");
    expect(form).not.toHaveTextContent("hooks.example.net");

    await user.click(within(form).getByRole("checkbox", { name: "Webhookに送る" }));

    expect(await within(form).findByText(/サーバーの設定ファイルで決めた送り先（hooks\.example\.net）へ送ります/)).toBeInTheDocument();
    // Only the host is shown: the rest of the address may hold a key.
    expect(document.body).not.toHaveTextContent("path-secret");
    expect(document.body).not.toHaveTextContent("s3cret");
  });

  it("says that nothing is sent while the server has no address, and still saves the rule", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings/rules" });
    const form = await section("ルールの追加");
    await user.type(within(form).getByRole("textbox", { name: /値/ }), "outage");
    await user.click(within(form).getByRole("checkbox", { name: "Webhookに送る" }));

    expect(await within(form).findByText(/Webhookの送り先が決まっていないので、いまは送りません。/)).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "ルールを追加" }));

    await waitFor(() => expect(listRules(server.db).map((rule) => rule.actions)).toEqual([["webhook"]]));
    const list = await section("ルールの一覧");
    expect(await within(list).findByText("操作：Webhookに送る")).toBeInTheDocument();
  });
});

describe("the webhook section of the rule page", () => {
  it("is not shown while no rule sends to the webhook and nothing was sent", async () => {
    const server = makeServer(undefined, { webhook: HOOK });
    createRule(server.db, { scope: { type: "all" }, conditions: [title("x")], actions: ["star"] }, server.clock);
    renderApp({ server, route: "/settings/rules" });
    await within(await section("ルールの一覧")).findByText("操作：スターを付ける");
    expect(screen.queryByRole("region", { name: "Webhook" })).not.toBeInTheDocument();
  });

  it("says where it sends, what waits, and what became of the latest articles", async () => {
    const server = makeServer(undefined, { webhook: HOOK });
    const feed = insertFeed(server.db, { url: "https://status.example.org/feed.xml", title: "Status", categoryId: null }, server.clock);
    createRule(server.db, { scope: { type: "all" }, conditions: [title("outage")], actions: ["webhook"] }, server.clock);
    const sent = seedFeedArticle(server.db, feed.id, { title: "Sent outage", at: AT });
    const refused = seedFeedArticle(server.db, feed.id, { title: "Refused outage", at: AT });
    const waiting = seedFeedArticle(server.db, feed.id, { title: "Waiting outage", at: AT });
    requestWebhookDelivery(server.db, sent, "2026-03-01T11:01:00.000Z");
    recordWebhookDelivered(server.db, sent, "2026-03-01T11:01:05.000Z");
    requestWebhookDelivery(server.db, refused, "2026-03-01T11:02:00.000Z");
    for (let attempt = 0; attempt < 4; attempt += 1) recordWebhookFailure(server.db, refused, "2026-03-01T11:02:05.000Z", "HTTP status 403");
    requestWebhookDelivery(server.db, waiting, "2026-03-01T11:03:00.000Z");
    renderApp({ server, route: "/settings/rules" });

    const webhook = await section("Webhook");
    expect(webhook).toHaveTextContent("送り先は hooks.example.net です。リクエストに署名を付けています。");
    expect(webhook).toHaveTextContent("送り先はサーバーの設定ファイルでだけ変えられます。");
    expect(webhook).toHaveTextContent("送信待ち 1件、送れなかったもの 1件");
    const rows = within(within(webhook).getByRole("list", { name: "最近の送信" })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Waiting outage3月1日 11:03送信待ち",
      "Refused outage3月1日 11:02送れませんでした（送り先が 403 を返しました）",
      "Sent outage3月1日 11:01送信済み",
    ]);
    expect(webhook).not.toHaveTextContent("path-secret");
  });

  it("says that the server has no address when a rule sends to the webhook", async () => {
    const server = makeServer();
    createRule(server.db, { scope: { type: "all" }, conditions: [title("outage")], actions: ["webhook"] }, server.clock);
    renderApp({ server, route: "/settings/rules" });
    expect(await section("Webhook")).toHaveTextContent("送り先が決まっていません。サーバーの config.yaml の webhook.url に送り先を書いて、サーバーを起動し直すと送ります。");
  });
});
