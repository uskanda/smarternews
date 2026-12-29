import { getFeed, insertFeed, listFeeds, updateFeed } from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeServer, renderApp, type TestServer } from "../testing/harness.tsx";

const section = (name: string) => screen.findByRole("region", { name });
const list = () => section("購読フィードの一覧");
const bulk = () => screen.getByRole("group", { name: "選んだ購読フィードの操作" });
const AT = "2026-03-01T10:00:00.000Z";

function feedOf(server: TestServer, title: string, categoryId: number | null = null) {
  return insertFeed(server.db, { url: `https://${title.toLowerCase()}.example.org/feed.xml`, title, categoryId }, server.clock);
}

/** Three feeds without a category, and a news category to move them into. */
function seeded() {
  const server = makeServer();
  const tools = server.category("Tools");
  const a = feedOf(server, "Alpha");
  const b = feedOf(server, "Beta");
  const c = feedOf(server, "Gamma");
  return { server, tools, a, b, c };
}

async function opened(server: TestServer) {
  const view = renderApp({ server, route: "/settings/feeds" });
  await within(await list()).findByText("Alpha");
  return view;
}

describe("changing several subscribed feeds at once", () => {
  it("offers nothing to do until a feed is chosen, and counts the chosen ones", async () => {
    const { server } = seeded();
    const { user } = await opened(server);
    expect(screen.queryByRole("group", { name: "選んだ購読フィードの操作" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Alphaを選ぶ" }));
    await user.click(screen.getByRole("checkbox", { name: "Gammaを選ぶ" }));

    expect(bulk()).toHaveTextContent("2件を選択中");
    // Nothing is done before an action is chosen.
    expect(within(bulk()).getByRole("button", { name: "実行する" })).toBeDisabled();
  });

  it("chooses every feed with one checkbox, and none again", async () => {
    const { server } = seeded();
    const { user } = await opened(server);

    await user.click(screen.getByRole("checkbox", { name: "すべて選ぶ" }));
    expect(bulk()).toHaveTextContent("3件を選択中");
    expect(screen.getByRole("checkbox", { name: "Betaを選ぶ" })).toBeChecked();

    await user.click(screen.getByRole("checkbox", { name: "すべて選ぶ" }));
    expect(screen.queryByRole("group", { name: "選んだ購読フィードの操作" })).not.toBeInTheDocument();
  });

  it("moves the chosen feeds to a category and leaves the others", async () => {
    const { server, tools, a, b, c } = seeded();
    const { user } = await opened(server);
    await user.click(screen.getByRole("checkbox", { name: "Alphaを選ぶ" }));
    await user.click(screen.getByRole("checkbox", { name: "Betaを選ぶ" }));

    await user.selectOptions(within(bulk()).getByRole("combobox", { name: "まとめて行う操作" }), "カテゴリを移す");
    await user.selectOptions(within(bulk()).getByRole("combobox", { name: "移す先のカテゴリ" }), "Tools");
    await user.click(within(bulk()).getByRole("button", { name: "実行する" }));

    expect(await screen.findByText("2件の購読フィードを変更しました")).toBeInTheDocument();
    expect(getFeed(server.db, a.id).categoryId).toBe(tools.id);
    expect(getFeed(server.db, b.id).categoryId).toBe(tools.id);
    expect(getFeed(server.db, c.id).categoryId).toBeNull();
    // Done with: nothing stays chosen.
    await waitFor(() => expect(screen.queryByRole("group", { name: "選んだ購読フィードの操作" })).not.toBeInTheDocument());
  });

  it("pauses and resumes, and switches summaries, translation and full content", async () => {
    const { server, a, b } = seeded();
    updateFeed(server.db, b.id, { enabled: false });
    const { user } = await opened(server);
    const apply = async (action: string) => {
      await user.click(screen.getByRole("checkbox", { name: "すべて選ぶ" }));
      await user.selectOptions(within(bulk()).getByRole("combobox", { name: "まとめて行う操作" }), action);
      await user.click(within(bulk()).getByRole("button", { name: "実行する" }));
      await waitFor(() => expect(screen.queryByRole("group", { name: "選んだ購読フィードの操作" })).not.toBeInTheDocument());
    };
    const all = () => listFeeds(server.db);

    await apply("取得を一時停止する");
    expect(all().map((feed) => feed.enabled)).toEqual([false, false, false]);
    await apply("取得を再開する");
    expect(all().map((feed) => feed.enabled)).toEqual([true, true, true]);
    await apply("自動で要約する");
    expect(all().map((feed) => feed.autoSummarize)).toEqual([true, true, true]);
    await apply("自動の要約をやめる");
    expect(getFeed(server.db, a.id).autoSummarize).toBe(false);
    await apply("翻訳する");
    expect(all().map((feed) => feed.translate)).toEqual([true, true, true]);
    await apply("翻訳をやめる");
    expect(getFeed(server.db, a.id).translate).toBe(false);
    await apply("全文を取得する");
    expect(all().map((feed) => feed.fetchFullContent)).toEqual([true, true, true]);
    await apply("全文の取得をやめる");
    expect(getFeed(server.db, a.id).fetchFullContent).toBe(false);
  });

  it("asks before unsubscribing, says what goes, and unsubscribes only after the answer", async () => {
    const { server, a, b, c } = seeded();
    seedFeedArticle(server.db, a.id, { title: "One", at: AT });
    seedFeedArticle(server.db, b.id, { title: "Two", at: AT });
    seedFeedArticle(server.db, b.id, { title: "Three", at: AT });
    const { user } = await opened(server);
    await user.click(screen.getByRole("checkbox", { name: "Alphaを選ぶ" }));
    await user.click(screen.getByRole("checkbox", { name: "Betaを選ぶ" }));
    await user.selectOptions(within(bulk()).getByRole("combobox", { name: "まとめて行う操作" }), "登録を解除する");
    await user.click(within(bulk()).getByRole("button", { name: "実行する" }));

    const dialog = await screen.findByRole("alertdialog", { name: "2件の購読フィードの登録を解除しますか" });
    expect(dialog).toHaveTextContent("Alpha、Beta");
    expect(dialog).toHaveTextContent("配信記事3件が消えます");
    expect(listFeeds(server.db)).toHaveLength(3);

    await user.click(within(dialog).getByRole("button", { name: "やめる" }));
    expect(listFeeds(server.db)).toHaveLength(3);
    // Backing out keeps the choice, so that another action can follow.
    expect(bulk()).toHaveTextContent("2件を選択中");

    await user.click(within(bulk()).getByRole("button", { name: "実行する" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "登録を解除する" }));

    expect(await screen.findByText("2件の購読フィードの登録を解除しました")).toBeInTheDocument();
    expect(listFeeds(server.db).map((feed) => feed.id)).toEqual([c.id]);
  });

  it("says how many could not be changed, and keeps those chosen", async () => {
    const { server, tools, a, b } = seeded();
    const { user } = await opened(server);
    await user.click(screen.getByRole("checkbox", { name: "Alphaを選ぶ" }));
    await user.click(screen.getByRole("checkbox", { name: "Betaを選ぶ" }));
    // Beta goes while the page is open: the change to it fails.
    server.db.prepare("DELETE FROM feeds WHERE id = ?").run(b.id);

    await user.selectOptions(within(bulk()).getByRole("combobox", { name: "まとめて行う操作" }), "カテゴリを移す");
    await user.selectOptions(within(bulk()).getByRole("combobox", { name: "移す先のカテゴリ" }), "Tools");
    await user.click(within(bulk()).getByRole("button", { name: "実行する" }));

    expect(await screen.findByText("1件の購読フィードを変更しました。1件は変更できませんでした。")).toBeInTheDocument();
    expect(getFeed(server.db, a.id).categoryId).toBe(tools.id);
  });
});
