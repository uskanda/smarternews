import {
  applyInterpretation,
  createRun,
  createTopic,
  insertCandidate,
  getCategory,
  getSettings,
  getTopic,
  insertFeed,
  listCategories,
  listTopics,
  recordSearchAttempt,
  saveArticleNote,
  setArticleFlags,
  updateCategory,
} from "@smarternews/core";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { buildConnectLink } from "@smarternews/client";
import { API_TOKEN } from "@smarternews/server/testing";
import { makeServer, renderApp, viewInUse, type TestServer } from "../testing/harness.tsx";
import { resetScrollReadState } from "../lib/scroll-read.ts";
import { resetThemeState } from "../lib/theme.ts";
import { qrPath } from "./ConnectCode.tsx";

const section = (name: string) => screen.findByRole("region", { name });

function topic(server: TestServer, categoryId: number, text: string, interpreted = false) {
  const created = createTopic(server.db, categoryId, { text }, server.clock);
  if (interpreted) {
    applyInterpretation(server.db, created.id, {
      queries: [`${text} query`],
      criteria: `only ${text}`,
      suggestedSources: { newsSearch: true, llmSearch: false },
    });
  }
  return created;
}

describe("the pages of the settings", () => {
  const pages = () => within(screen.getByRole("navigation", { name: "設定のページ" }));
  const links = () => within(screen.getByRole("navigation", { name: "設定の区画" })).getAllByRole("link");
  const names = () => screen.getAllByRole("region").map((region) => region.getAttribute("aria-label") ?? region.querySelector("h2")?.textContent);

  /** The links at the top name the sections of the page in their order, and each points at its section. */
  function expectSections(sections: string[]) {
    expect(links().map((link) => link.textContent)).toEqual(sections);
    expect(names()).toEqual(sections);
    for (const [index, link] of links().entries()) {
      const target = document.getElementById(link.getAttribute("href")!.split("#")[1]!);
      expect(target).toHaveAccessibleName(sections[index]);
    }
  }

  it("names the three pages on each of them, and marks the one that is open", async () => {
    const { user, path } = renderApp({ route: "/settings" });
    await section("全体設定");
    expect(pages().getAllByRole("link").map((link) => link.textContent)).toEqual(["読む内容", "この端末", "運用"]);
    expect(pages().getByRole("link", { name: "読む内容" })).toHaveAttribute("aria-current", "page");

    await user.click(pages().getByRole("link", { name: "この端末" }));
    await section("この端末の設定");
    expect(path()).toBe("/settings/device");
    expect(pages().getByRole("link", { name: "この端末" })).toHaveAttribute("aria-current", "page");
    expect(pages().getByRole("link", { name: "読む内容" })).not.toHaveAttribute("aria-current");

    await user.click(pages().getByRole("link", { name: "運用" }));
    await section("プロバイダー");
    expect(path()).toBe("/settings/operations");
    expect(pages().getByRole("link", { name: "運用" })).toHaveAttribute("aria-current", "page");
  });

  it("holds what decides the content on the first page", async () => {
    renderApp({ route: "/settings" });
    await section("全体設定");

    expectSections(["カテゴリ", "購読フィード", "語の色付け", "読み手情報", "全体設定", "設定ファイル"]);
  });

  it("holds what belongs to this browser and to the app on the second page", async () => {
    renderApp({ route: "/settings/device" });
    await section("この端末の設定");

    expectSections(["この端末の設定", "アプリの接続", "トークン"]);
  });

  it("holds the providers and the usage on the third page, with a way to the runs", async () => {
    const { user, path } = renderApp({ route: "/settings/operations" });
    await section("プロバイダー");
    await screen.findByRole("table", { name: "日ごとの利用量" });

    expectSections(["プロバイダー", "利用量"]);
    await user.click(within(screen.getByRole("banner")).getByRole("link", { name: "実行履歴" }));
    await waitFor(() => expect(path()).toBe("/runs"));
  });

  it("scrolls to a section that appears once the settings are in", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    renderApp({ route: "/settings#reader" });

    const reader = await section("読み手情報");
    await waitFor(() => expect(scroll.mock.contexts).toContain(reader));
    scroll.mockRestore();
  });

  it("scrolls to the usage once it is in", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    renderApp({ route: "/settings/operations#usage" });

    const usage = await section("利用量");
    await waitFor(() => expect(scroll.mock.contexts).toContain(usage));
    scroll.mockRestore();
  });

  it("moves to the section a link names", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const { user } = renderApp({ route: "/settings/device" });
    const tokens = await section("トークン");

    await user.click(within(screen.getByRole("navigation", { name: "設定の区画" })).getByRole("link", { name: "トークン" }));

    await waitFor(() => expect(scroll.mock.contexts).toContain(tokens));
    scroll.mockRestore();
    // The next Tab goes on from the section, not from the links at the top.
    await waitFor(() => expect(within(tokens).getByRole("heading", { name: "トークン" })).toHaveFocus());
  });

  it("moves the focus to the heading of the section the address names", async () => {
    renderApp({ route: "/settings/operations#providers" });

    const providers = await section("プロバイダー");
    await waitFor(() => expect(within(providers).getByRole("heading", { name: "プロバイダー" })).toHaveFocus());
  });

  it.each([
    ["#providers", "運用", "プロバイダー"],
    ["#usage", "運用", "利用量"],
    ["#device", "この端末", "この端末の設定"],
    ["#connect", "この端末", "アプリの接続"],
    ["#tokens", "この端末", "トークン"],
  ])("follows an address from before the split, /settings%s, to where the section is now", async (hash, page, name) => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    renderApp({ route: `/settings${hash}` });

    const moved = await section(name);
    expect(pages().getByRole("link", { current: "page" })).toHaveTextContent(page);
    await waitFor(() => expect(scroll.mock.contexts).toContain(moved));
    scroll.mockRestore();
  });

  it("leads from the runs to the providers and the usage", async () => {
    const { user, path } = renderApp({ route: "/runs" });

    await user.click(await screen.findByRole("link", { name: "プロバイダーと利用量" }));
    await section("プロバイダー");
    expect(path()).toBe("/settings/operations");
  });
});

describe("the links to the sections of a category", () => {
  const SECTIONS = ["カテゴリの設定", "トピック", "トピックの成績", "実行", "削除"];
  const nav = () => screen.getByRole("navigation", { name: "カテゴリの区画" });

  it("lists the five sections under the heading, each pointing at its section", async () => {
    const server = makeServer();
    const category = server.category("Security");
    renderApp({ server, route: `/settings/categories/${category.id}` });
    await section("実行");

    const links = within(nav()).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(SECTIONS);
    for (const [index, link] of links.entries()) {
      const [path, id] = link.getAttribute("href")!.split("#");
      expect(path).toBe(`/settings/categories/${category.id}`);
      expect(document.getElementById(id!)).toHaveAccessibleName(SECTIONS[index]);
    }
  });

  it("scrolls to the section the address names once the topics and their stats are in", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws");
    renderApp({ server, route: `/settings/categories/${category.id}#run` });

    const run = await section("実行");
    await waitFor(() => expect(scroll.mock.contexts).toContain(run));
    scroll.mockRestore();
  });

  it("moves to the section a link names", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const server = makeServer();
    const category = server.category("Security");
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });
    const remove = await section("削除");

    await user.click(within(nav()).getByRole("link", { name: "削除" }));

    await waitFor(() => expect(scroll.mock.contexts).toContain(remove));
    scroll.mockRestore();
  });
});

describe("the main action of the settings", () => {
  it("is none: no button stands out over the others", async () => {
    renderApp({ route: "/settings" });
    await section("全体設定");

    for (const button of screen.getAllByRole("button")) expect(button).not.toHaveClass("bg-primary");
  });
});

describe("the list of categories", () => {
  it("shows every category with its kind, schedule and number of topics, and marks the disabled ones", async () => {
    const server = makeServer();
    const security = server.category("Security");
    server.category("Events", "event");
    const off = server.category("Paused");
    updateCategory(server.db, off.id, { enabled: false });
    topic(server, security.id, "one");
    topic(server, security.id, "two");
    renderApp({ server, route: "/settings" });

    const categories = await section("カテゴリ");
    const row = (name: string) => within(categories).getByRole("link", { name }).closest("li")!;
    await waitFor(() => expect(row("Security")).toHaveTextContent("トピック 2"));
    expect(row("Security")).toHaveTextContent("ニュース");
    expect(row("Security")).toHaveTextContent("05:00");
    expect(row("Events")).toHaveTextContent("イベント");
    expect(row("Paused")).toHaveTextContent("無効");
    expect(row("Security")).not.toHaveTextContent("無効");
  });

  it("creates a category with the defaults and opens it for editing", async () => {
    const server = makeServer();
    const { user, path } = renderApp({ server, route: "/settings" });

    await user.type(await screen.findByLabelText("カテゴリの名前"), "Security");
    await user.click(screen.getByRole("radio", { name: "ニュース" }));
    await user.click(screen.getByRole("button", { name: "カテゴリを追加" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Security" })).toBeInTheDocument();
    expect(path()).toBe(`/settings/categories/${listCategories(server.db)[0]!.id}`);
    expect(screen.getByLabelText("実行時刻")).toHaveValue("05:00");
    expect(screen.getByLabelText("最低重要度")).toHaveValue(3);
    expect(screen.getByLabelText("件数上限")).toHaveValue(5);
    expect(screen.getByLabelText("対象期間（時間）")).toHaveValue(24);
  });
});

describe("editing a category", () => {
  it("shows the kind without a way to change it", async () => {
    const server = makeServer();
    const category = server.category("Security");
    renderApp({ server, route: `/settings/categories/${category.id}` });

    await screen.findByRole("heading", { level: 1, name: "Security" });
    expect(screen.getByText("種別")).toBeInTheDocument();
    expect(screen.getByText("ニュース")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /種別/ })).not.toBeInTheDocument();
  });

  it("saves the schedule and shows it again after a reload", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const first = renderApp({ server, route: `/settings/categories/${category.id}` });

    const schedule = await screen.findByLabelText("実行時刻");
    await first.user.clear(schedule);
    await first.user.type(schedule, "05:00, 12:00, 18:00");
    await first.user.click(within(await section("カテゴリの設定")).getByRole("button", { name: "保存する" }));

    expect(await screen.findByRole("status")).toHaveTextContent("カテゴリを保存しました");
    expect(getCategory(server.db, category.id).schedule).toEqual(["05:00", "12:00", "18:00"]);
    first.unmount();
    renderApp({ server, route: `/settings/categories/${category.id}` });
    expect(await screen.findByLabelText("実行時刻")).toHaveValue("05:00, 12:00, 18:00");
  });

  it("asks for the window of an event category in days", async () => {
    const server = makeServer();
    const category = server.category("Events", "event");
    renderApp({ server, route: `/settings/categories/${category.id}` });

    expect(await screen.findByLabelText("対象期間（今後の日数）")).toHaveValue(7);
    expect(screen.queryByLabelText("対象期間（時間）")).not.toBeInTheDocument();
  });

  it("shows the reason next to a field whose value the server refused, and keeps what was stored", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const field = await screen.findByLabelText("最低重要度");
    await user.clear(field);
    await user.type(field, "9");
    await user.click(within(await section("カテゴリの設定")).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(field).toHaveAccessibleDescription(/5/));
    expect(field).toBeInvalid();
    expect(getCategory(server.db, category.id).minImportance).toBe(3);
  });

  it("says the range of the number of articles, and does not send a number above it", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const field = await screen.findByLabelText("件数上限");
    expect(field).toHaveAccessibleDescription(/1から50まで/);
    expect(screen.getByLabelText("対象期間（時間）")).toHaveAccessibleDescription(/1から720まで/);
    await user.clear(field);
    await user.type(field, "51");
    await user.click(screen.getByRole("button", { name: "保存する" }));

    expect(await screen.findByText("件数上限は1から50までの数にしてください。")).toBeInTheDocument();
    expect(field).toHaveAccessibleDescription(/件数上限は1から50までの数にしてください。/);
    expect(field).toBeInvalid();
    expect(getCategory(server.db, category.id).maxArticlesPerRun).toBe(5);
  });

  it("names the time in the wrong form by its place, before sending", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const field = await screen.findByLabelText("実行時刻");
    await user.clear(field);
    await user.type(field, "05:00, 5時");
    await user.click(screen.getByRole("button", { name: "保存する" }));

    expect(await screen.findByText("実行時刻の2つ目の形が正しくありません。05:00 のように24時間表記で書いてください。")).toBeInTheDocument();
    expect(getCategory(server.db, category.id).schedule).toEqual(["05:00"]);
  });

  it("asks before leaving with unsaved changes, and stays when the user says so", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.type(await screen.findByLabelText("名前"), " and more");
    await user.click(within(screen.getByRole("navigation", { name: "項目" })).getByRole("link", { name: /^未読/ }));

    const dialog = await screen.findByRole("alertdialog", { name: "保存していない変更があります" });
    expect(dialog).toHaveTextContent("このまま移動すると、次の変更は保存されません：カテゴリの設定");
    await user.click(within(dialog).getByRole("button", { name: "編集を続ける" }));

    expect(path()).toBe(`/settings/categories/${category.id}`);
    expect(screen.getByLabelText("名前")).toHaveValue("Security and more");
  });

  it("leaves when the user chooses to discard the changes", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.type(await screen.findByLabelText("名前"), " and more");
    await user.click(within(screen.getByRole("navigation", { name: "項目" })).getByRole("link", { name: /^未読/ }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "破棄して移動" }));

    await waitFor(() => expect(path()).toBe("/unread"));
    expect(getCategory(server.db, category.id).name).toBe("Security");
  });
});

describe("the link to the list of a category", () => {
  it("leads from a news category to its list of articles", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await screen.findByRole("heading", { level: 1, name: "Security" });
    expect(screen.queryByRole("link", { name: "イベントの一覧" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "記事の一覧" }));

    await waitFor(() => expect(path()).toBe("/c/security"));
  });

  it("is called the list of events for an event category", async () => {
    const server = makeServer();
    const category = server.category("Events", "event");
    renderApp({ server, route: `/settings/categories/${category.id}` });

    await screen.findByRole("heading", { level: 1, name: "Events" });
    expect(screen.getByRole("link", { name: "イベントの一覧" })).toHaveAttribute("href", "/c/events");
    expect(screen.queryByRole("link", { name: "記事の一覧" })).not.toBeInTheDocument();
  });

  it("is there for a disabled category too", async () => {
    const server = makeServer();
    const category = server.category("Security");
    updateCategory(server.db, category.id, { enabled: false });
    renderApp({ server, route: `/settings/categories/${category.id}` });

    await screen.findByRole("heading", { level: 1, name: "Security" });
    expect(screen.getByRole("link", { name: "記事の一覧" })).toHaveAttribute("href", "/c/security");
  });

  it("asks before leaving with unsaved changes", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.type(await screen.findByLabelText("名前"), " and more");
    await user.click(screen.getByRole("link", { name: "記事の一覧" }));

    await screen.findByRole("alertdialog", { name: "保存していない変更があります" });
    expect(path()).toBe(`/settings/categories/${category.id}`);
  });
});

describe("deleting a category", () => {
  function seeded() {
    const server = makeServer();
    const category = server.category("Security");
    for (const text of ["one", "two", "three"]) topic(server, category.id, text);
    for (let index = 0; index < 40; index += 1) server.article(category.id);
    return { server, category };
  }

  it("says how many topics and articles go with it, offers disabling instead, and waits for confirmation", async () => {
    const { server, category } = seeded();
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "カテゴリを削除" }));

    const dialog = await screen.findByRole("alertdialog", { name: "カテゴリを削除しますか" });
    await waitFor(() => expect(dialog).toHaveTextContent("トピック3件と記事40件"));
    expect(within(dialog).getByRole("button", { name: "無効にする" })).toBeInTheDocument();
    expect(listCategories(server.db)).toHaveLength(1);
  });

  it("deletes after confirmation and returns to the settings", async () => {
    const { server, category } = seeded();
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "カテゴリを削除" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "削除する" }));

    await waitFor(() => expect(listCategories(server.db)).toEqual([]));
    await waitFor(() => expect(path()).toBe("/settings"));
  });

  it("takes the annotations of its generated articles out of the list of annotations", async () => {
    const { server, category } = seeded();
    const other = server.category("Other");
    saveArticleNote(server.db, server.article(category.id), "消えるメモ", server.clock().toISOString());
    saveArticleNote(server.db, server.article(other.id), "残るメモ", server.clock().toISOString());
    const { user, path } = renderApp({ server, route: "/annotations" });
    expect(await screen.findByText("消えるメモ")).toBeInTheDocument();

    const nav = () => screen.getByRole("navigation", { name: "項目" });
    await user.click(within(nav()).getByRole("link", { name: "設定" }));
    await user.click(await screen.findByRole("link", { name: "Security" }));
    await user.click(await screen.findByRole("button", { name: "カテゴリを削除" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "削除する" }));
    await waitFor(() => expect(path()).toBe("/settings"));

    await user.click(within(nav()).getByRole("link", { name: /^注釈/ }));
    const list = await screen.findByRole("region", { name: "注釈の一覧" });
    expect(await within(list).findByText("残るメモ")).toBeInTheDocument();
    expect(within(list).queryByText("消えるメモ")).toBeNull();
  });

  it("disables instead when the user chooses that", async () => {
    const { server, category } = seeded();
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "カテゴリを削除" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "無効にする" }));

    await waitFor(() => expect(getCategory(server.db, category.id).enabled).toBe(false));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("topics", () => {
  it("shows the search queries and criteria of an interpreted topic, and says when one is still waiting", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    topic(server, category.id, "ransomware");
    renderApp({ server, route: `/settings/categories/${category.id}` });

    const topics = await section("トピック");
    const item = (text: string) => within(topics).getByText(text).closest("li")!;
    await within(topics).findByText("ransomware");
    expect(item("exploited flaws")).toHaveTextContent("exploited flaws query");
    expect(item("exploited flaws")).toHaveTextContent("only exploited flaws");
    expect(item("ransomware")).toHaveTextContent("次の実行で解釈されます");
  });

  it("says how many misses came after the interpretation, and has the topic interpreted again on request", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const missedTopic = topic(server, category.id, "exploited flaws", true);
    topic(server, category.id, "ransomware", true);
    for (const title of ["Off topic one", "Off topic two"]) {
      const id = server.article(category.id, { title, topicIds: [missedTopic.id] });
      setArticleFlags(server.db, id, { missed: true }, server.clock().toISOString());
    }
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const topics = await section("トピック");
    const item = (await within(topics).findByText("exploited flaws")).closest("li")!;
    await waitFor(() => expect(item).toHaveTextContent("前の解釈のあとに、外れの印を付けた記事が2件あります"));
    expect(within(topics).getByText("ransomware").closest("li")).not.toHaveTextContent("外れ");

    await user.click(within(item).getByRole("button", { name: "解釈し直す" }));

    await waitFor(() => expect(getTopic(server.db, missedTopic.id).interpreted).toBe(false));
    await waitFor(() => expect(item).toHaveTextContent("外れの印を付けた記事が2件あります。次の解釈で、判定基準に反映されます。"));
  });

  it("lists the misses of a topic when asked, with links to the articles still stored", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const missedTopic = topic(server, category.id, "exploited flaws", true);
    const kept = server.article(category.id, { title: "Off topic one", topicIds: [missedTopic.id] });
    const gone = server.article(category.id, { title: "Off topic two", topicIds: [missedTopic.id] });
    for (const id of [kept, gone]) setArticleFlags(server.db, id, { missed: true }, server.clock().toISOString());
    server.db.prepare("DELETE FROM articles WHERE id = ?").run(gone);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });
    const item = (await within(await section("トピック")).findByText("exploited flaws")).closest("li")!;

    const toggle = await within(item).findByRole("button", { name: "外れの記事を見る" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);

    const misses = await within(item).findByRole("list", { name: "exploited flaws の外れの記事" });
    expect(within(misses).getAllByRole("listitem").map((entry) => entry.textContent)).toEqual([
      expect.stringContaining("Off topic two"),
      expect.stringContaining("Off topic one"),
    ]);
    expect(within(misses).getByRole("link", { name: "Off topic one" })).toHaveAttribute("href", `/all/${kept}`);
    expect(within(misses).queryByRole("link", { name: "Off topic two" })).not.toBeInTheDocument();

    await user.click(within(item).getByRole("button", { name: "外れの記事を隠す" }));
    expect(within(item).queryByRole("list", { name: "exploited flaws の外れの記事" })).not.toBeInTheDocument();
  });

  it("opens the editor of the topic named in the hash, with the focus in its text, and leaves the others closed", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    const target = topic(server, category.id, "ransomware");
    renderApp({ server, route: `/settings/categories/${category.id}#topic-${target.id}` });

    const text = await screen.findByLabelText("トピックの文章");
    expect(text).toHaveValue("ransomware");
    expect(text).toHaveFocus();
    expect(text.closest("li")).toHaveAttribute("id", `topic-${target.id}`);
    expect(screen.getAllByLabelText("トピックの文章")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "exploited flaws を編集" })).toBeInTheDocument();
  });

  it("opens no editor when the hash names a topic that is not there", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    renderApp({ server, route: `/settings/categories/${category.id}#topic-9999` });

    expect(await screen.findByRole("button", { name: "exploited flaws を編集" })).toBeInTheDocument();
    expect(screen.queryByLabelText("トピックの文章")).not.toBeInTheDocument();
  });

  it("adds a topic, says when it will be interpreted, offers to run now, and starts no run by itself", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user, requests } = renderApp({ server, route: `/settings/categories/${category.id}` });

    for (const text of ["first topic", "second topic", "third topic"]) {
      await user.type(await screen.findByLabelText("新しいトピック"), text);
      await user.click(screen.getByRole("button", { name: "トピックを追加" }));
      await within(await section("トピック")).findByText(text);
    }

    expect(listTopics(server.db, category.id).map((entry) => entry.text)).toEqual(["first topic", "second topic", "third topic"]);
    expect(await screen.findByRole("status")).toHaveTextContent("次の実行で解釈されます");
    expect(screen.getByRole("button", { name: "いま実行" })).toBeEnabled();
    expect(requests.filter((request) => request.startsWith("POST") && request.endsWith("/runs"))).toEqual([]);
  });

  it("saves a feed added to a topic", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const created = topic(server, category.id, "exploited flaws", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "exploited flaws を編集" }));
    await user.type(screen.getByLabelText("フィードのURL"), "https://example.org/feed.xml");
    await user.click(within(await section("トピック")).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getTopic(server.db, created.id).sources.feeds).toEqual(["https://example.org/feed.xml"]));
    expect(await screen.findByRole("status")).toHaveTextContent("保存しました");
  });

  it("shows a topic as waiting for interpretation again after its text is changed", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const created = topic(server, category.id, "exploited flaws", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "exploited flaws を編集" }));
    const text = screen.getByLabelText("トピックの文章");
    await user.clear(text);
    await user.type(text, "exploited flaws in routers");
    await user.click(within(await section("トピック")).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getTopic(server.db, created.id).interpreted).toBe(false));
    const item = (await within(await section("トピック")).findByText("exploited flaws in routers")).closest("li")!;
    await waitFor(() => expect(item).toHaveTextContent("次の実行で解釈されます"));
  });

  it("saves edited search queries and the search market of a topic", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const created = topic(server, category.id, "exploited flaws", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "exploited flaws を編集" }));
    const queries = screen.getByLabelText("検索語");
    await user.clear(queries);
    await user.type(queries, "zero day{Enter}kev catalog");
    await user.type(screen.getByLabelText("検索の言語"), "en");
    await user.type(screen.getByLabelText("検索の地域"), "US");
    await user.click(within(await section("トピック")).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getTopic(server.db, created.id).queries).toEqual(["zero day", "kev catalog"]));
    expect(getTopic(server.db, created.id).search).toEqual({ language: "en", region: "US" });
  });

  it("warns next to the model search choice when the provider cannot search", async () => {
    const server = makeServer(undefined, { webSearch: false });
    const category = server.category("Security");
    topic(server, category.id, "local events", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "local events を編集" }));

    const choice = screen.getByRole("checkbox", { name: "LLM検索" });
    await waitFor(() => expect(choice).toHaveAccessibleDescription(/いまの設定では使われません/));
  });

  it("gives no such warning when the provider can search", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "local events", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "local events を編集" }));
    await screen.findByRole("region", { name: "トピック" });

    expect(screen.getByRole("checkbox", { name: "LLM検索" })).not.toHaveAccessibleDescription(/使われません/);
  });

  describe("web search by the model cut to once a day", () => {
    const NOTE = "新しい候補が続けて見つからないため、1日1回に減らしています。";

    /** A topic whose web search by the model found no new candidate in three runs in a row. */
    function reduced(server: TestServer, categoryId: number) {
      const created = createTopic(server.db, categoryId, { text: "local events", sources: { llmSearch: true } }, server.clock);
      for (let index = 0; index < 3; index += 1) {
        const run = createRun(server.db, { categoryId, trigger: "manual", slot: null }, server.clock);
        recordSearchAttempt(server.db, {
          runId: run.id,
          topicId: created.id,
          kind: "llm-search",
          engine: null,
          query: created.text,
          ok: true,
          returned: 0,
          googleAttempted: 0,
          googleUnresolved: 0,
          createdAt: server.clock().toISOString(),
        });
      }
      return created;
    }

    it("says so next to the choice, and puts it back to every run", async () => {
      const server = makeServer();
      const category = server.category("Security");
      const created = reduced(server, category.id);
      const { user, requests } = renderApp({ server, route: `/settings/categories/${category.id}` });

      await user.click(await screen.findByRole("button", { name: "local events を編集" }));
      expect(await screen.findByText(NOTE)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "元に戻す" }));

      await waitFor(() => expect(screen.queryByText(NOTE)).not.toBeInTheDocument());
      expect(requests).toContain(`POST /api/v1/topics/${created.id}/llm-search/restore`);
      expect(getTopic(server.db, created.id).llmSearchReduced).toBe(false);
    });

    it("keeps the note and says so when it cannot be put back", async () => {
      const server = makeServer();
      const category = server.category("Security");
      reduced(server, category.id);
      let down = false;
      const { user } = renderApp({ server, route: `/settings/categories/${category.id}`, offline: () => down });

      await user.click(await screen.findByRole("button", { name: "local events を編集" }));
      await screen.findByText(NOTE);
      down = true;
      await user.click(screen.getByRole("button", { name: "元に戻す" }));

      expect(await screen.findByText("LLM検索を元に戻せませんでした。もう一度試してください。")).toBeInTheDocument();
      expect(screen.getByText(NOTE)).toBeInTheDocument();
    });

    it("says nothing for a topic whose search is not cut", async () => {
      const server = makeServer();
      const category = server.category("Security");
      topic(server, category.id, "local events", true);
      const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

      await user.click(await screen.findByRole("button", { name: "local events を編集" }));
      await screen.findByRole("checkbox", { name: "LLM検索" });

      expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    });
  });

  it("moves the focus into the editor that opens, and back to the button when it closes", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "exploited flaws を編集" }));
    expect(screen.getByLabelText("トピックの文章")).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.getByRole("button", { name: "exploited flaws を編集" })).toHaveFocus();
  });

  it("returns the focus to the button after a topic is saved", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "exploited flaws を編集" }));
    await user.click(within(await section("トピック")).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "exploited flaws を編集" })).toHaveFocus());
  });

  it("deletes a topic after confirmation and keeps the articles", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    server.article(category.id, { title: "Written earlier" });
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "exploited flaws を編集" }));
    await user.click(screen.getByRole("button", { name: "トピックを削除" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "削除する" }));

    await waitFor(() => expect(listTopics(server.db, category.id)).toEqual([]));
    expect(server.db.prepare("SELECT count(*) AS n FROM articles").get()).toEqual({ n: 1 });
    await waitFor(() => expect(screen.getByRole("heading", { name: "トピック" })).toHaveFocus());
  });
});

describe("the stats of the topics", () => {
  /** Stores a candidate of the topic collected now: rejected by the judge unless it says otherwise. */
  function candidate(
    server: TestServer,
    categoryId: number,
    topicId: number,
    options: {
      host?: string;
      status?: "pending" | "rejected";
      reasonCode?: "below-minimum" | "over-limit" | "no-date" | "blocked-site" | "missed-follow-up" | "stopped-follow-up" | null;
      sourceKind?: "news-search" | "subscription";
    } = {},
  ) {
    const run = createRun(server.db, { categoryId, trigger: "manual", slot: null }, server.clock);
    insertCandidate(server.db, {
      categoryId,
      runId: run.id,
      url: `https://example.org/${Math.random()}`,
      fetchable: true,
      title: "A page",
      snippet: "",
      siteName: "A site",
      siteHost: options.host ?? "",
      publishedAt: null,
      sourceKind: options.sourceKind ?? "news-search",
      status: options.status ?? "rejected",
      reason: "why",
      reasonCode: options.reasonCode ?? null,
      importance: 2,
      topicIds: [topicId],
      now: server.clock().toISOString(),
    });
  }

  it("follows the topics, with what each topic brought in the last 30 days", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const flaws = topic(server, category.id, "exploited flaws", true);
    candidate(server, category.id, flaws.id, { host: "ads.example" });
    candidate(server, category.id, flaws.id, { host: "ads.example", reasonCode: "below-minimum" });
    candidate(server, category.id, flaws.id, { host: "blocked.example", reasonCode: "blocked-site" });
    candidate(server, category.id, flaws.id, { status: "pending", sourceKind: "subscription" });
    candidate(server, category.id, flaws.id, { reasonCode: "missed-follow-up" });
    candidate(server, category.id, flaws.id, { reasonCode: "stopped-follow-up" });
    const missed = server.article(category.id, { topicIds: [flaws.id] });
    server.article(category.id, { topicIds: [flaws.id] });
    setArticleFlags(server.db, missed, { missed: true }, server.clock().toISOString());
    renderApp({ server, route: `/settings/categories/${category.id}` });

    const stats = await section("トピックの成績");
    const regions = screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"));
    expect(regions.indexOf("トピックの成績")).toBe(regions.indexOf("トピック") + 1);
    const row = await within(stats).findByRole("listitem");
    expect(row).toHaveAttribute("id", `topic-stats-${flaws.id}`);
    await waitFor(() => expect(row).toHaveTextContent("集めた候補6件（ニュース検索 5、購読フィード 1）"));
    expect(row).toHaveTextContent("判定での除外1件");
    expect(row).toHaveTextContent("基準未満1件");
    expect(row).toHaveTextContent("サイトの除外1件");
    expect(row).toHaveTextContent("印のある記事の続報2件");
    expect(row).toHaveTextContent("作った記事2件");
    expect(row).toHaveTextContent("外れ1/2件（50%）");
    expect(row).toHaveTextContent("よく除外されるサイトads.example 2件");
    expect(within(row).getByRole("link", { name: "exploited flaws" })).toHaveAttribute("href", `/settings/categories/${category.id}#topic-${flaws.id}`);
  });

  it("puts the topics with problems first when asked, and back in their order when not", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const fine = topic(server, category.id, "fine topic", true);
    topic(server, category.id, "empty topic", true);
    const missing = topic(server, category.id, "missing topic", true);
    candidate(server, category.id, fine.id, { status: "pending" });
    candidate(server, category.id, missing.id, { status: "pending" });
    setArticleFlags(server.db, server.article(category.id, { topicIds: [missing.id] }), { missed: true }, server.clock().toISOString());
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const stats = await section("トピックの成績");
    const order = () => within(stats).getAllByRole("listitem").map((item) => within(item).getByRole("link").textContent);
    await waitFor(() => expect(order()).toEqual(["fine topic", "empty topic", "missing topic"]));

    await user.click(within(stats).getByRole("checkbox", { name: "問題のあるトピックを先頭へ" }));
    expect(order()).toEqual(["empty topic", "missing topic", "fine topic"]);

    await user.click(within(stats).getByRole("checkbox", { name: "問題のあるトピックを先頭へ" }));
    expect(order()).toEqual(["fine topic", "empty topic", "missing topic"]);
  });

  it("opens the editor of a topic from its row", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const stats = await section("トピックの成績");
    await user.click(await within(stats).findByRole("link", { name: "exploited flaws" }));

    expect(await screen.findByLabelText("トピックの文章")).toHaveValue("exploited flaws");
  });

  it("opens the editor again when the same topic is followed a second time", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const server = makeServer();
    const category = server.category("Security");
    const flaws = topic(server, category.id, "exploited flaws", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const stats = await section("トピックの成績");
    const link = await within(stats).findByRole("link", { name: "exploited flaws" });
    await user.click(link);
    const item = document.getElementById(`topic-${flaws.id}`)!;
    await screen.findByLabelText("トピックの文章");
    await user.click(within(item).getByRole("button", { name: "閉じる" }));
    expect(screen.queryByLabelText("トピックの文章")).not.toBeInTheDocument();
    scroll.mockClear();

    await user.click(link);

    const text = await screen.findByLabelText("トピックの文章");
    expect(text).toHaveValue("exploited flaws");
    expect(text).toHaveFocus();
    await waitFor(() => expect(scroll.mock.contexts).toContain(item));
    scroll.mockRestore();
  });

  it("keeps what is typed in an open editor when its topic is followed again, and moves the focus to its text", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const server = makeServer();
    const category = server.category("Security");
    const flaws = topic(server, category.id, "exploited flaws", true);
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const stats = await section("トピックの成績");
    const link = await within(stats).findByRole("link", { name: "exploited flaws" });
    await user.click(link);
    const text = await screen.findByLabelText("トピックの文章");
    await user.clear(text);
    await user.type(text, "zero-days");
    const item = document.getElementById(`topic-${flaws.id}`)!;
    scroll.mockClear();

    await user.click(link);

    expect(screen.getByLabelText("トピックの文章")).toBe(text);
    expect(text).toHaveValue("zero-days");
    await waitFor(() => expect(text).toHaveFocus());
    await waitFor(() => expect(scroll.mock.contexts).toContain(item));
    scroll.mockRestore();
  });

  it("counts a topic added on the page", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.type(await screen.findByLabelText("新しいトピック"), "ransomware");
    await user.click(screen.getByRole("button", { name: "トピックを追加" }));

    const stats = await section("トピックの成績");
    expect(await within(stats).findByRole("link", { name: "ransomware" })).toBeInTheDocument();
  });
});

describe("reader information and global settings", () => {
  it("saves the reader information and says when it takes effect", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });

    const reader = await section("読み手情報");
    await user.type(within(reader).getByLabelText("読み手情報"), "Maintains web services.");
    await user.click(within(reader).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getSettings(server.db).readerInfo).toBe("Maintains web services."));
    expect(reader).toHaveTextContent("次の実行から");
    expect(await screen.findByRole("status")).toHaveTextContent("保存しました");
  });

  it("shows the reason next to an unknown time zone and keeps the stored one", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });

    const global = await section("全体設定");
    const field = within(global).getByLabelText("タイムゾーン");
    await waitFor(() => expect(field).toHaveValue("UTC"));
    await user.clear(field);
    await user.type(field, "Mars/Olympus");
    await user.click(within(global).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(field).toBeInvalid());
    // The description keeps the field's hint and adds the reason after it.
    expect(field).toHaveAccessibleDescription(/タイムゾーンは、Asia\/Tokyo のような IANA のタイムゾーン名にしてください。/);
    // The server's own words are English, and are not shown.
    expect(global).not.toHaveTextContent(/is not an IANA time zone name/);
    expect(getSettings(server.db).timeZone).toBe("UTC");
  });

  it("saves the output language and the default search market", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });

    const global = await section("全体設定");
    const language = within(global).getByLabelText("出力言語");
    await waitFor(() => expect(language).toHaveValue("ja"));
    await user.clear(language);
    await user.type(language, "en");
    await user.click(within(global).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getSettings(server.db).outputLanguage).toBe("en"));
  });
});

describe("the times digests are made", () => {
  it("shows the stored times, and saves new ones written with commas and spaces", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });

    const global = await section("全体設定");
    const field = within(global).getByLabelText("ダイジェストを作る時刻");
    await waitFor(() => expect(field).toHaveValue(getSettings(server.db).digestSchedule.join(", ")));
    await user.clear(field);
    await user.type(field, "18:30, 06:30");
    await user.click(within(global).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getSettings(server.db).digestSchedule).toEqual(["06:30", "18:30"]));
    await waitFor(() => expect(field).toHaveValue("06:30, 18:30"));
  });

  it("saves an empty field as no times", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });

    const global = await section("全体設定");
    const field = within(global).getByLabelText("ダイジェストを作る時刻");
    await waitFor(() => expect(field).not.toHaveValue(""));
    await user.clear(field);
    await user.click(within(global).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getSettings(server.db).digestSchedule).toEqual([]));
  });

  it("shows the reason next to a time that does not exist and keeps the stored times", async () => {
    const server = makeServer();
    const before = getSettings(server.db).digestSchedule;
    const { user } = renderApp({ server, route: "/settings" });

    const global = await section("全体設定");
    const field = within(global).getByLabelText("ダイジェストを作る時刻");
    await waitFor(() => expect(field).not.toHaveValue(""));
    await user.clear(field);
    await user.type(field, "25:00");
    await user.click(within(global).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(field).toBeInvalid());
    expect(field).toHaveAccessibleDescription(/ダイジェストを作る時刻の1つ目の形が正しくありません。/);
    expect(getSettings(server.db).digestSchedule).toEqual(before);
  });
});

describe("moving on after marking all as read", () => {
  it("is a switch in the global settings that is saved with them", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });

    const global = await section("全体設定");
    const box = within(global).getByRole("checkbox", { name: "「すべて既読にする」のあと、未読のある次の項目へ移る" });
    expect(box).not.toBeChecked();
    await user.click(box);
    await user.click(within(global).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getSettings(server.db).advanceAfterMarkAll).toBe(true));
  });
});

describe("duplicate removal", () => {
  const label = "ほかの購読フィードが先に配信した記事を、全体とカテゴリの一覧に出さない";

  it("is switched on in the global settings of a server that never changed it", async () => {
    const server = makeServer();
    renderApp({ server, route: "/settings" });
    const global = await section("全体設定");
    expect(within(global).getByRole("checkbox", { name: label })).toBeChecked();
    expect(within(global).getByText(/購読フィードの一覧には出ます/)).toBeInTheDocument();
  });

  it("can be switched off and saved", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const global = await section("全体設定");
    await user.click(within(global).getByRole("checkbox", { name: label }));
    await user.click(within(global).getByRole("button", { name: "保存する" }));
    await waitFor(() => expect(getSettings(server.db).removeDuplicates).toBe(false));
  });
});

describe("the settings file", () => {
  it("hands the settings file to the browser for saving", async () => {
    const server = makeServer();
    server.category("Security");
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return "blob:settings";
    });
    URL.revokeObjectURL = vi.fn();
    const { user } = renderApp({ server, route: "/settings" });

    await user.click(within(await section("設定ファイル")).getByRole("button", { name: "書き出す" }));

    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(await blobs[0]!.text()).toContain("slug: security");
  });

  it("loads a settings file and says what was created", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const file = new File(
      ["version: 1\ncategories:\n  - slug: cars\n    name: Cars\n    kind: news\n    topics:\n      - text: New models\n  - slug: bikes\n    name: Bikes\n    kind: news\n"],
      "settings.yaml",
      { type: "application/yaml" },
    );

    const settingsFile = await section("設定ファイル");
    await user.upload(within(settingsFile).getByLabelText("読み込む設定ファイル"), file);
    await user.click(within(settingsFile).getByRole("button", { name: "読み込む" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "読み込む" }));

    await waitFor(() => expect(settingsFile).toHaveTextContent("カテゴリを2件作成"));
    expect(settingsFile).toHaveTextContent("トピックを1件作成");
    // Read out when it appears, as the result of loading an OPML file is.
    expect(within(settingsFile).getByRole("status")).toHaveTextContent("カテゴリを2件作成");
    expect(await within(await section("カテゴリ")).findByRole("link", { name: "Cars" })).toBeInTheDocument();
  });

  it("names the bad entry of a file that does not fit, and changes nothing", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const file = new File(["version: 1\ncategories:\n  - slug: a\n    name: A\n    kind: weather\n"], "bad.yaml");

    const settingsFile = await section("設定ファイル");
    await user.upload(within(settingsFile).getByLabelText("読み込む設定ファイル"), file);
    await user.click(within(settingsFile).getByRole("button", { name: "読み込む" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "読み込む" }));

    const alert = await within(settingsFile).findByRole("alert");
    expect(alert).toHaveTextContent("categories.0.kind: kindは、選べる値の中から選んでください。");
    expect(alert).not.toHaveTextContent(/Invalid/);
    expect(listCategories(server.db)).toEqual([]);
  });

  it("asks before loading, with the file's name and what loading overwrites", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const file = new File(["version: 1\ncategories:\n  - slug: cars\n    name: Cars\n    kind: news\n"], "moved.yaml");

    const settingsFile = await section("設定ファイル");
    await user.upload(within(settingsFile).getByLabelText("読み込む設定ファイル"), file);
    await user.click(within(settingsFile).getByRole("button", { name: "読み込む" }));

    const dialog = await screen.findByRole("alertdialog", { name: "設定ファイルを読み込みますか" });
    expect(dialog).toHaveTextContent("moved.yaml");
    expect(dialog).toHaveTextContent("一致するカテゴリ、トピック、購読フィードを更新します");
    expect(dialog).toHaveTextContent("読み手情報と全体設定を上書きします");
    expect(dialog).toHaveTextContent("元に戻せません");
    expect(dialog).toHaveTextContent("先に「書き出す」で控えを取れます");
    expect(within(dialog).getByRole("button", { name: "やめる" })).toHaveFocus();
    expect(listCategories(server.db)).toEqual([]);
  });

  it("loads nothing when the loading is called off", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const file = new File(["version: 1\ncategories:\n  - slug: cars\n    name: Cars\n    kind: news\n"], "moved.yaml");

    const settingsFile = await section("設定ファイル");
    await user.upload(within(settingsFile).getByLabelText("読み込む設定ファイル"), file);
    await user.click(within(settingsFile).getByRole("button", { name: "読み込む" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "やめる" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(listCategories(server.db)).toEqual([]);
    expect(settingsFile).not.toHaveTextContent("件作成");
  });

  it("explains that loading updates, creates and never deletes", async () => {
    renderApp({ route: "/settings" });
    const settingsFile = await section("設定ファイル");
    expect(settingsFile).toHaveTextContent("ファイルに書かれていないカテゴリとトピックは消えません");
    expect(settingsFile).toHaveTextContent("カテゴリと購読フィードは、ファイルに書かれた順に並びます");
  });
});

describe("the fields after the settings change elsewhere", () => {
  const moved = "version: 1\nsettings:\n  timeZone: Asia/Tokyo\n  readerInfo: Maintains web services.\n";

  async function load(user: ReturnType<typeof renderApp>["user"], text: string) {
    const settingsFile = await section("設定ファイル");
    await user.upload(within(settingsFile).getByLabelText("読み込む設定ファイル"), new File([text], "moved.yaml"));
    await user.click(within(settingsFile).getByRole("button", { name: "読み込む" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "読み込む" }));
  }

  it("shows the loaded values, and saving the global settings keeps them", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const global = await section("全体設定");
    const zone = within(global).getByLabelText("タイムゾーン");
    await waitFor(() => expect(zone).toHaveValue("UTC"));

    await load(user, moved);

    await waitFor(() => expect(zone).toHaveValue("Asia/Tokyo"));
    expect(within(await section("読み手情報")).getByLabelText("読み手情報")).toHaveValue("Maintains web services.");
    const days = within(global).getByLabelText("更新が止まったとみなす日数");
    await user.clear(days);
    await user.type(days, "45");
    await user.click(within(global).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getSettings(server.db).staleFeedDays).toBe(45));
    expect(getSettings(server.db)).toMatchObject({ timeZone: "Asia/Tokyo", readerInfo: "Maintains web services." });
  });

  it("replaces what was not saved with the loaded values, and leaves nothing unsaved", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const unloadStopped = () => !fireEvent(window, new Event("beforeunload", { cancelable: true }));
    const global = await section("全体設定");
    const zone = within(global).getByLabelText("タイムゾーン");
    await waitFor(() => expect(zone).toHaveValue("UTC"));
    await user.clear(zone);
    await user.type(zone, "Europe/Berlin");
    expect(unloadStopped()).toBe(true);

    await load(user, moved);

    await waitFor(() => expect(zone).toHaveValue("Asia/Tokyo"));
    await waitFor(() => expect(unloadStopped()).toBe(false));
  });

  it("keeps what was not saved in the global settings when only the reader information changes", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const global = await section("全体設定");
    const zone = within(global).getByLabelText("タイムゾーン");
    await waitFor(() => expect(zone).toHaveValue("UTC"));
    await user.clear(zone);
    await user.type(zone, "Europe/Berlin");

    const reader = await section("読み手情報");
    await user.type(within(reader).getByLabelText("読み手情報"), "Maintains web services.");
    await user.click(within(reader).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getSettings(server.db).readerInfo).toBe("Maintains web services."));
    expect(zone).toHaveValue("Europe/Berlin");
  });

  it("keeps the focus on the save buttons after saving", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const global = await section("全体設定");
    const days = within(global).getByLabelText("更新が止まったとみなす日数");
    await waitFor(() => expect(days).not.toHaveValue(""));
    await user.clear(days);
    await user.type(days, "45");
    const saveGlobal = within(global).getByRole("button", { name: "保存する" });
    await user.click(saveGlobal);
    await waitFor(() => expect(getSettings(server.db).staleFeedDays).toBe(45));
    expect(saveGlobal).toHaveFocus();

    const reader = await section("読み手情報");
    await user.type(within(reader).getByLabelText("読み手情報"), "Maintains web services.");
    const saveReader = within(reader).getByRole("button", { name: "保存する" });
    await user.click(saveReader);
    await waitFor(() => expect(getSettings(server.db).readerInfo).toBe("Maintains web services."));
    expect(saveReader).toHaveFocus();
  });
});

describe("connecting the Android app", () => {
  it("shows no connection code until the user asks for it, and says that the code holds the token", async () => {
    renderApp({ route: "/settings/device" });

    expect(await screen.findByRole("button", { name: "アプリ接続用のQRコードを表示する" })).toBeInTheDocument();
    expect(within(await section("アプリの接続")).getByRole("button", { name: "アプリ接続用のQRコードを表示する" })).toBeInTheDocument();
    expect(within(await section("トークン")).queryByRole("button", { name: "アプリ接続用のQRコードを表示する" })).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "接続用のQRコード" })).not.toBeInTheDocument();
    expect(screen.getByText(/QRコードにはトークンが含まれます/)).toBeInTheDocument();
  });

  it("shows a code that holds the address of the server the browser is on, and the stored token", async () => {
    const { user } = renderApp({ route: "/settings/device" });

    await user.click(await screen.findByRole("button", { name: "アプリ接続用のQRコードを表示する" }));

    const code = await screen.findByRole("img", { name: "接続用のQRコード" });
    const expected = qrPath(buildConnectLink(window.location.origin, API_TOKEN));
    expect(code.querySelector("path")?.getAttribute("d")).toBe(expected.d);
    expect(expected.d.length).toBeGreaterThan(100);
  });

  it("shows a code with the entered token where the browser keeps no site data", async () => {
    const denied = () => {
      throw new DOMException("The site data is blocked.", "SecurityError");
    };
    const spies = [
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied),
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied),
      vi.spyOn(Storage.prototype, "removeItem").mockImplementation(denied),
    ];
    onTestFinished(() => spies.forEach((spy) => spy.mockRestore()));
    const { user } = renderApp({ route: "/settings/device", token: null });

    await user.type(await screen.findByLabelText("APIのトークン"), API_TOKEN);
    await user.click(screen.getByRole("button", { name: "接続する" }));
    await user.click(await screen.findByRole("button", { name: "アプリ接続用のQRコードを表示する" }));

    const code = await screen.findByRole("img", { name: "接続用のQRコード" });
    expect(code.querySelector("path")?.getAttribute("d")).toBe(qrPath(buildConnectLink(window.location.origin, API_TOKEN)).d);
  });

  it("draws the code black on white in the dark scheme too", async () => {
    const { user } = renderApp({ route: "/settings/device" });
    await user.click(within(await screen.findByRole("radiogroup", { name: "配色" })).getByRole("radio", { name: "ダーク" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");

    await user.click(screen.getByRole("button", { name: "アプリ接続用のQRコードを表示する" }));

    // Fixed values, not colour tokens: a token would follow the scheme.
    const code = await screen.findByRole("img", { name: "接続用のQRコード" });
    expect(code).toHaveClass("bg-[#FFFFFF]");
    expect(code.querySelector("path")).toHaveAttribute("fill", "#000000");
  });

  it("takes the code away again when the dialog is closed", async () => {
    const { user } = renderApp({ route: "/settings/device" });
    await user.click(await screen.findByRole("button", { name: "アプリ接続用のQRコードを表示する" }));
    await screen.findByRole("img", { name: "接続用のQRコード" });

    await user.click(screen.getByRole("button", { name: "閉じる" }));

    await waitFor(() => expect(screen.queryByRole("img", { name: "接続用のQRコード" })).not.toBeInTheDocument());
  });
});

describe("keys while the connection code is shown", () => {
  it("does not leave the settings with g a", async () => {
    const { user, path } = renderApp({ route: "/settings/device" });
    await user.click(await screen.findByRole("button", { name: "アプリ接続用のQRコードを表示する" }));
    const dialog = await screen.findByRole("dialog", { name: "アプリを接続する" });
    within(dialog).getByRole("button", { name: "閉じる" }).focus();
    await user.keyboard("ga");

    expect(path()).toBe("/settings/device");
    expect(screen.getByRole("dialog", { name: "アプリを接続する" })).toBeInTheDocument();
  });
});

describe("qrPath", () => {
  it("draws the three corner squares every QR code has, inside a quiet border", () => {
    const { size, d } = qrPath("smarternews://connect?v=1&url=http%3A%2F%2Fnews.example&token=t");
    const border = 4;
    // The top-left finder pattern starts right after the border with a run of seven dark modules.
    expect(d.startsWith(`M${border} ${border}h7v1h-7z`)).toBe(true);
    expect(size).toBeGreaterThanOrEqual(21 + border * 2);
  });

  it("draws a different code for a different link", () => {
    expect(qrPath("smarternews://connect?v=1&url=a&token=1").d).not.toBe(qrPath("smarternews://connect?v=1&url=a&token=2").d);
  });
});

describe("the stored token", () => {
  it("asks before it is removed, saying that it has to be entered again", async () => {
    const { user } = renderApp({ route: "/settings/device" });

    await user.click(await screen.findByRole("button", { name: "このブラウザーからトークンを消す" }));

    const dialog = await screen.findByRole("alertdialog", { name: "トークンを消しますか" });
    expect(dialog).toHaveTextContent("サーバーで表示したトークンをもう一度入力");
    expect(within(dialog).getByRole("button", { name: "やめる" })).toHaveFocus();
    expect(window.localStorage.getItem("smarternews.token")).not.toBeNull();
  });

  it("is removed once confirmed, and the app asks for it again", async () => {
    const { user } = renderApp({ route: "/settings/device" });

    await user.click(await screen.findByRole("button", { name: "このブラウザーからトークンを消す" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "消す" }));

    expect(await screen.findByLabelText("APIのトークン")).toBeInTheDocument();
    expect(window.localStorage.getItem("smarternews.token")).toBeNull();
  });

  it("stays when the removal is called off", async () => {
    const { user } = renderApp({ route: "/settings/device" });

    await user.click(await screen.findByRole("button", { name: "このブラウザーからトークンを消す" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "やめる" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(window.localStorage.getItem("smarternews.token")).not.toBeNull();
    expect(screen.getByRole("heading", { name: "設定", level: 1 })).toBeInTheDocument();
  });
});

describe("the colour scheme", () => {
  const choice = async (name: string) => within(await screen.findByRole("radiogroup", { name: "配色" })).getByRole("radio", { name });

  it("offers following the device and the three schemes, and follows the device until the user chooses", async () => {
    renderApp({ route: "/settings/device" });

    const group = await screen.findByRole("radiogroup", { name: "配色" });
    expect(within(group).getAllByRole("radio").map((radio) => (radio as HTMLInputElement).labels?.[0]?.textContent)).toEqual([
      "端末に従う",
      "ライト",
      "ダーク",
      "ダークブルー",
    ]);
    expect(await choice("端末に従う")).toBeChecked();
    expect(document.documentElement).not.toHaveAttribute("data-theme");
  });

  it("shows the page in the chosen scheme at once, without a save", async () => {
    const { user, requests } = renderApp({ route: "/settings/device" });

    await user.click(await choice("ダークブルー"));

    expect(document.documentElement).toHaveAttribute("data-theme", "darkblue");
    expect(await choice("ダークブルー")).toBeChecked();
    expect(requests.filter((request) => !request.startsWith("GET"))).toEqual([]);
  });

  it("goes back to following the device", async () => {
    const { user } = renderApp({ route: "/settings/device" });

    await user.click(await choice("ダーク"));
    await user.click(await choice("端末に従う"));

    expect(document.documentElement).not.toHaveAttribute("data-theme");
    expect(await choice("端末に従う")).toBeChecked();
  });

  it("keeps the choice over a reload", async () => {
    const first = renderApp({ route: "/settings/device" });
    await first.user.click(await choice("ダーク"));
    first.unmount();
    resetThemeState();

    renderApp({ route: "/settings/device", server: first.server });

    expect(await choice("ダーク")).toBeChecked();
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  });

  it("is chosen with the arrow keys", async () => {
    const { user } = renderApp({ route: "/settings/device" });
    (await choice("端末に従う")).focus();

    await user.keyboard("{ArrowDown}");

    expect(await choice("ライト")).toBeChecked();
    expect(await choice("ライト")).toHaveFocus();
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
  });

  it("says that the choice is kept in this browser only", async () => {
    renderApp({ route: "/settings/device" });

    expect(await section("この端末の設定")).toHaveTextContent("このブラウザーだけに保存");
    expect(await screen.findByRole("radiogroup", { name: "配色" })).toHaveAccessibleDescription(/このブラウザーだけに保存/);
  });
});

describe("the settings of this device", () => {
  const toggle = () => screen.findByRole("checkbox", { name: "スクロールした記事を既読にする" });

  it("holds the colour scheme and the switch to mark read what is scrolled past, and says the server gets neither", async () => {
    renderApp({ route: "/settings/device" });

    const region = await section("この端末の設定");
    expect(within(region).getByRole("radiogroup", { name: "配色" })).toBeInTheDocument();
    expect(within(region).getByRole("checkbox", { name: "スクロールした記事を既読にする" })).toBeInTheDocument();
    expect(region).toHaveTextContent("このブラウザーだけに保存し、サーバーには送りません");
    expect(screen.queryByRole("region", { name: "配色" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("radiogroup", { name: "配色" })).toHaveLength(1);
  });

  it("shows the switch off until it is chosen, and says what it does", async () => {
    renderApp({ route: "/settings/device" });

    expect(await toggle()).not.toBeChecked();
    expect(await toggle()).toHaveAccessibleDescription(/一覧の上端を越えた記事を既読にします/);
  });

  it("is turned on with the Space key, at once and without a save, and stays on over a reload", async () => {
    const first = renderApp({ route: "/settings/device" });
    (await toggle()).focus();

    await first.user.keyboard(" ");

    expect(await toggle()).toBeChecked();
    expect(window.localStorage.getItem("smarternews.scrollRead")).toBe("on");
    expect(first.requests.filter((request) => !request.startsWith("GET"))).toEqual([]);
    first.unmount();
    resetScrollReadState();

    renderApp({ route: "/settings/device", server: first.server });
    expect(await toggle()).toBeChecked();
  });

  it("holds the switch to hide the entries without unread articles, off until chosen and kept in this browser", async () => {
    const { user, requests } = renderApp({ route: "/settings/device" });
    const region = await section("この端末の設定");
    const hide = within(region).getByRole("checkbox", { name: "未読のない項目を左のペインで隠す" });
    expect(hide).not.toBeChecked();
    expect(hide).toHaveAccessibleDescription(/開いている項目と、取得に問題のある購読フィードは出します/);

    await user.click(hide);

    expect(hide).toBeChecked();
    expect(window.localStorage.getItem("smarternews.nav.hideRead")).toBe("on");
    expect(requests.filter((request) => !request.startsWith("GET"))).toEqual([]);
    await user.click(hide);
    expect(window.localStorage.getItem("smarternews.nav.hideRead")).toBeNull();
  });
});

describe("the days after which a feed counts as stale", () => {
  const label = "更新が止まったとみなす日数";

  it("shows 60 on a server that never changed it", async () => {
    renderApp({ server: makeServer(), route: "/settings" });
    const global = await section("全体設定");
    expect(within(global).getByLabelText(label)).toHaveValue(60);
  });

  it("is saved, and the list of feeds then drops the mark of a feed without new items for 61 days", async () => {
    const server = makeServer();
    const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog" }, server.clock);
    server.db
      .prepare("UPDATE feeds SET created_at = ?, last_new_item_at = ? WHERE id = ?")
      .run("2025-01-01T00:00:00.000Z", new Date(server.clock().getTime() - 61 * 86_400_000).toISOString(), feed.id);
    const { user } = renderApp({ server, route: "/settings/feeds" });
    const row = async () => (await within(await section("購読フィードの一覧")).findByText("Blog")).closest("li")!;
    expect(await row()).toHaveTextContent("更新が止まっています");

    await user.click(screen.getByRole("link", { name: "設定へ戻る" }));
    const global = await section("全体設定");
    const field = within(global).getByLabelText(label);
    await user.clear(field);
    await user.type(field, "90");
    await user.click(within(global).getByRole("button", { name: "保存する" }));
    await waitFor(() => expect(getSettings(server.db).staleFeedDays).toBe(90));

    await user.click(await screen.findByRole("link", { name: "購読フィードを設定する" }));
    await waitFor(async () => expect(await row()).not.toHaveTextContent("更新が止まっています"));
  });

  it("is not saved outside 1 to 365, and the field says what is allowed", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });
    const global = await section("全体設定");
    const field = within(global).getByLabelText(label);
    await user.clear(field);
    await user.type(field, "0");
    await user.click(within(global).getByRole("button", { name: "保存する" }));
    expect(await within(global).findByText("更新が止まったとみなす日数は1から365までの数にしてください。")).toBeInTheDocument();
    expect(field).toHaveAccessibleDescription(/1から365までの数にしてください/);
    expect(getSettings(server.db).staleFeedDays).toBe(60);
  });
});

describe("changes not saved yet", () => {
  const pane = () => screen.getByRole("navigation", { name: "項目" });
  const toUnread = (user: ReturnType<typeof renderApp>["user"]) => user.click(within(pane()).getByRole("link", { name: /^未読/ }));
  const question = () => screen.findByRole("alertdialog", { name: "保存していない変更があります" });
  /** Whether the page asked the browser to confirm before a reload or closing the tab. */
  const unloadStopped = () => !fireEvent(window, new Event("beforeunload", { cancelable: true }));

  function withTopic() {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "ransomware", true);
    return { server, category };
  }

  it("asks before leaving an edited topic for the left pane, names it, and keeps the text when the user stays", async () => {
    const { server, category } = withTopic();
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "ransomware を編集" }));
    await user.type(screen.getByLabelText("トピックの文章"), " gangs");
    await toUnread(user);

    const dialog = await question();
    expect(dialog).toHaveTextContent("トピック『ransomware』の編集");
    await user.click(within(dialog).getByRole("button", { name: "編集を続ける" }));
    expect(path()).toBe(`/settings/categories/${category.id}`);
    expect(screen.getByLabelText("トピックの文章")).toHaveValue("ransomware gangs");
  });

  it("asks before Shift+J leaves an edited topic", async () => {
    const { server, category } = withTopic();
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "ransomware を編集" }));
    await user.type(screen.getByLabelText("トピックの文章"), " gangs");
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Shift>}J{/Shift}");

    expect(await question()).toHaveTextContent("トピック『ransomware』の編集");
    expect(path()).toBe(`/settings/categories/${category.id}`);
  });

  it("asks before an entry picked by its name with g u leaves an edited topic", async () => {
    const { server, category } = withTopic();
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "ransomware を編集" }));
    await user.type(screen.getByLabelText("トピックの文章"), " gangs");
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("gu");
    await user.type(await screen.findByRole("combobox", { name: "項目の名前" }), "secu{Enter}");

    expect(await question()).toHaveTextContent("トピック『ransomware』の編集");
    expect(path()).toBe(`/settings/categories/${category.id}`);
  });

  it("names every part with changes", async () => {
    const { server, category } = withTopic();
    const { user } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.type(await screen.findByLabelText("名前"), " and more");
    await user.click(await screen.findByRole("button", { name: "ransomware を編集" }));
    await user.type(screen.getByLabelText("トピックの文章"), " gangs");
    await toUnread(user);

    const dialog = await question();
    expect(dialog).toHaveTextContent("カテゴリの設定");
    expect(dialog).toHaveTextContent("トピック『ransomware』の編集");
  });

  it("closes an unchanged topic at once, and asks before closing a changed one", async () => {
    const { server, category } = withTopic();
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.click(await screen.findByRole("button", { name: "ransomware を編集" }));
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.queryByLabelText("トピックの文章")).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "ransomware を編集" }));
    await user.type(screen.getByLabelText("トピックの文章"), " gangs");
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    const dialog = await question();
    expect(dialog).toHaveTextContent("このトピックに加えた変更は保存されません。");
    await user.click(within(dialog).getByRole("button", { name: "編集を続ける" }));
    expect(screen.getByLabelText("トピックの文章")).toHaveValue("ransomware gangs");

    await user.click(screen.getByRole("button", { name: "閉じる" }));
    await user.click(within(await question()).getByRole("button", { name: "破棄して閉じる" }));
    await waitFor(() => expect(screen.queryByLabelText("トピックの文章")).not.toBeInTheDocument());
    expect(getTopic(server.db, listTopics(server.db, category.id)[0]!.id).text).toBe("ransomware");

    await toUnread(user);
    await waitFor(() => expect(path()).toBe("/unread"));
  });

  it("asks for a new topic being written, and not for one of spaces only", async () => {
    const { server, category } = withTopic();
    const first = renderApp({ server, route: `/settings/categories/${category.id}` });

    await first.user.type(await screen.findByLabelText("新しいトピック"), "supply chain");
    await toUnread(first.user);
    expect(await question()).toHaveTextContent("新しいトピック");
    first.unmount();

    const second = renderApp({ server, route: `/settings/categories/${category.id}` });
    await second.user.type(await screen.findByLabelText("新しいトピック"), "   ");
    await toUnread(second.user);
    await waitFor(() => expect(second.path()).toBe("/unread"));
  });

  it("does not ask after the category is deleted", async () => {
    const { server, category } = withTopic();
    const { user, path } = renderApp({ server, route: `/settings/categories/${category.id}` });

    await user.type(await screen.findByLabelText("名前"), " and more");
    await user.click(screen.getByRole("button", { name: "カテゴリを削除" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "削除する" }));

    await waitFor(() => expect(path()).toBe("/settings"));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("asks for a category name being written, and opens the category once it is added", async () => {
    const server = makeServer();
    const { user, path } = renderApp({ server, route: "/settings" });

    await user.type(await screen.findByLabelText("カテゴリの名前"), "Security");
    await toUnread(user);
    const dialog = await question();
    expect(dialog).toHaveTextContent("新しいカテゴリの名前");
    await user.click(within(dialog).getByRole("button", { name: "編集を続ける" }));

    await user.click(screen.getByRole("button", { name: "カテゴリを追加" }));
    await screen.findByRole("heading", { level: 1, name: "Security" });
    expect(path()).toBe(`/settings/categories/${listCategories(server.db)[0]!.id}`);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("asks for the reader information, and not once it is saved", async () => {
    const server = makeServer();
    const { user, path } = renderApp({ server, route: "/settings" });

    const reader = await section("読み手情報");
    await user.type(within(reader).getByLabelText("読み手情報"), "Maintains web services.");
    await toUnread(user);
    const dialog = await question();
    expect(dialog).toHaveTextContent("読み手情報");
    await user.click(within(dialog).getByRole("button", { name: "編集を続ける" }));

    await user.click(within(reader).getByRole("button", { name: "保存する" }));
    await waitFor(() => expect(getSettings(server.db).readerInfo).toBe("Maintains web services."));
    await toUnread(user);
    await waitFor(() => expect(path()).toBe("/unread"));
  });

  it("asks for the global settings, and discards them when the user leaves", async () => {
    const server = makeServer();
    const { user, path } = renderApp({ server, route: "/settings" });

    const field = within(await section("全体設定")).getByLabelText("タイムゾーン");
    await waitFor(() => expect(field).toHaveValue("UTC"));
    await user.clear(field);
    await user.type(field, "Asia/Tokyo");
    await toUnread(user);
    const dialog = await question();
    expect(dialog).toHaveTextContent("全体設定");
    await user.click(within(dialog).getByRole("button", { name: "破棄して移動" }));

    await waitFor(() => expect(path()).toBe("/unread"));
    expect(getSettings(server.db).timeZone).toBe("UTC");
  });

  it("does not ask once the global settings are saved", async () => {
    const server = makeServer();
    const { user, path } = renderApp({ server, route: "/settings" });

    const global = await section("全体設定");
    const language = within(global).getByLabelText("出力言語");
    await waitFor(() => expect(language).toHaveValue("ja"));
    await user.clear(language);
    await user.type(language, "en");
    await user.click(within(global).getByRole("button", { name: "保存する" }));
    await waitFor(() => expect(getSettings(server.db).outputLanguage).toBe("en"));

    await toUnread(user);
    await waitFor(() => expect(path()).toBe("/unread"));
  });

  it("does not ask for the settings of this device", async () => {
    const { user, path } = renderApp({ route: "/settings/device" });

    await user.click(within(await screen.findByRole("radiogroup", { name: "配色" })).getByRole("radio", { name: "ダーク" }));
    await user.click(screen.getByRole("checkbox", { name: "スクロールした記事を既読にする" }));
    await toUnread(user);

    await waitFor(() => expect(path()).toBe("/unread"));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("has the browser confirm a reload or closing the tab only while something is not saved", async () => {
    const { user } = renderApp({ route: "/settings" });
    const reader = await section("読み手情報");
    expect(unloadStopped()).toBe(false);

    await user.type(within(reader).getByLabelText("読み手情報"), "Maintains web services.");
    expect(unloadStopped()).toBe(true);

    await user.clear(within(reader).getByLabelText("読み手情報"));
    expect(unloadStopped()).toBe(false);
  });
});

describe("a change waiting for the server's answer", () => {
  const sent = (requests: string[], pattern: RegExp) => requests.filter((request) => pattern.test(request));

  it("deletes a topic once when 削除する is pressed twice, and says it was deleted", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    const { user, requests, hold } = renderApp({ server, route: `/settings/categories/${category.id}` });
    const held = hold(/^DELETE \/api\/v1\/topics\//);

    await user.click(await screen.findByRole("button", { name: "exploited flaws を編集" }));
    await user.click(screen.getByRole("button", { name: "トピックを削除" }));
    const dialog = await screen.findByRole("alertdialog");
    const remove = within(dialog).getByRole("button", { name: "削除する" });
    await user.click(remove);
    await user.click(remove);

    expect(remove).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "やめる" })).toBeEnabled();
    expect(sent(requests, /^DELETE /)).toHaveLength(1);
    await held.release();
    expect(await screen.findByRole("status")).toHaveTextContent("トピックを削除しました");
    expect(listTopics(server.db, category.id)).toEqual([]);
  });

  it("adds a topic once when トピックを追加 is pressed twice", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user, requests, hold } = renderApp({ server, route: `/settings/categories/${category.id}` });
    const held = hold(/^POST \/api\/v1\/categories\/\d+\/topics$/);

    await user.type(await screen.findByLabelText("新しいトピック"), "supply chain");
    const add = screen.getByRole("button", { name: "トピックを追加" });
    await user.click(add);
    await user.click(add);

    expect(add).toBeDisabled();
    expect(sent(requests, /^POST .*\/topics$/)).toHaveLength(1);
    await held.release();
    await within(await section("トピック")).findByText("supply chain");
    expect(listTopics(server.db, category.id)).toHaveLength(1);
  });

  it("holds both 削除する and 無効にする while either of them waits", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user, requests, hold } = renderApp({ server, route: `/settings/categories/${category.id}` });
    const held = hold(`PATCH /api/v1/categories/${category.id}`);

    await user.click(await screen.findByRole("button", { name: "カテゴリを削除" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "無効にする" }));
    await user.click(within(dialog).getByRole("button", { name: "無効にする" }));
    await user.click(within(dialog).getByRole("button", { name: "削除する" }));

    expect(within(dialog).getByRole("button", { name: "無効にする" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "削除する" })).toBeDisabled();
    expect(sent(requests, /^(PATCH|DELETE) /)).toHaveLength(1);
    await held.release();
    expect(await screen.findByRole("status")).toHaveTextContent("カテゴリを無効にしました");
    expect(listCategories(server.db)).toHaveLength(1);
  });

  it("deletes a category once when 削除する is pressed twice", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const { user, requests, hold, path } = renderApp({ server, route: `/settings/categories/${category.id}` });
    const held = hold(`DELETE /api/v1/categories/${category.id}`);

    await user.click(await screen.findByRole("button", { name: "カテゴリを削除" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "削除する" }));
    await user.click(within(dialog).getByRole("button", { name: "削除する" }));

    expect(within(dialog).getByRole("button", { name: "無効にする" })).toBeDisabled();
    expect(sent(requests, /^DELETE /)).toHaveLength(1);
    await held.release();
    await waitFor(() => expect(path()).toBe("/settings"));
    expect(await screen.findByRole("status")).toHaveTextContent("カテゴリを削除しました");
  });

  it("adds a category once when カテゴリを追加 is pressed twice", async () => {
    const server = makeServer();
    const { user, requests, hold } = renderApp({ server, route: "/settings" });
    const held = hold("POST /api/v1/categories");

    await user.type(await screen.findByLabelText("カテゴリの名前"), "Security");
    const add = screen.getByRole("button", { name: "カテゴリを追加" });
    await user.click(add);
    await user.click(add);

    expect(add).toBeDisabled();
    expect(sent(requests, /^POST \/api\/v1\/categories$/)).toHaveLength(1);
    await held.release();
    await screen.findByRole("heading", { level: 1, name: "Security" });
    expect(listCategories(server.db)).toHaveLength(1);
  });

  it.each([
    { name: "the reader information", region: "読み手情報", request: /^PATCH \/api\/v1\/settings$/ },
    { name: "the global settings", region: "全体設定", request: /^PATCH \/api\/v1\/settings$/ },
  ])("saves $name once while the answer waits", async ({ region, request }) => {
    const server = makeServer();
    const { user, requests, hold } = renderApp({ server, route: "/settings" });
    await waitFor(() => expect(requests.some((entry) => entry === "GET /api/v1/settings")).toBe(true));
    const held = hold(request);

    const part = await section(region);
    const save = within(part).getByRole("button", { name: "保存する" });
    await user.click(save);
    await user.click(save);

    expect(save).toBeDisabled();
    expect(sent(requests, request)).toHaveLength(1);
    await held.release();
    await waitFor(() => expect(save).toBeEnabled());
  });

  it("saves the settings of a category and of a topic once while the answer waits", async () => {
    const server = makeServer();
    const category = server.category("Security");
    topic(server, category.id, "exploited flaws", true);
    const { user, requests, hold } = renderApp({ server, route: `/settings/categories/${category.id}` });

    const categoryHeld = hold(`PATCH /api/v1/categories/${category.id}`);
    const settings = await section("カテゴリの設定");
    const saveCategory = within(settings).getByRole("button", { name: "保存する" });
    await user.click(saveCategory);
    await user.click(saveCategory);
    expect(saveCategory).toBeDisabled();
    expect(sent(requests, /^PATCH \/api\/v1\/categories\//)).toHaveLength(1);
    await categoryHeld.release();
    await waitFor(() => expect(saveCategory).toBeEnabled());

    const topicHeld = hold(/^PATCH \/api\/v1\/topics\//);
    await user.click(await screen.findByRole("button", { name: "exploited flaws を編集" }));
    const saveTopic = within(await section("トピック")).getByRole("button", { name: "保存する" });
    await user.click(saveTopic);
    await user.click(saveTopic);
    expect(saveTopic).toBeDisabled();
    expect(sent(requests, /^PATCH \/api\/v1\/topics\//)).toHaveLength(1);
    await topicHeld.release();
    expect(await screen.findByRole("status")).toHaveTextContent("トピックを保存しました");
  });

  it("keeps 読み込む held while a settings file is being loaded", async () => {
    const server = makeServer();
    const { user, requests, hold } = renderApp({ server, route: "/settings" });
    const held = hold("POST /api/v1/settings/import");
    const file = new File(["version: 1\ncategories:\n  - slug: cars\n    name: Cars\n    kind: news\n"], "settings.yaml");

    const settingsFile = await section("設定ファイル");
    await user.upload(within(settingsFile).getByLabelText("読み込む設定ファイル"), file);
    await user.click(within(settingsFile).getByRole("button", { name: "読み込む" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "読み込む" }));

    const load = within(settingsFile).getByRole("button", { name: "読み込む" });
    await waitFor(() => expect(load).toBeDisabled());
    await user.click(load);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(sent(requests, /^POST \/api\/v1\/settings\/import$/)).toHaveLength(1);
    await held.release();
    await waitFor(() => expect(settingsFile).toHaveTextContent("カテゴリを1件作成"));
    expect(load).toBeEnabled();
  });
});

describe("the default order of the lists in the settings", () => {
  it("shows the stored order, and saves another one", async () => {
    const server = makeServer();
    const { user } = renderApp({ server, route: "/settings" });

    const global = await section("全体設定");
    const field = within(global).getByLabelText("既定の並び順");
    await waitFor(() => expect(field).toHaveValue("newest"));
    expect(within(field).getAllByRole("option").map((option) => option.textContent)).toEqual(["新しい順", "古い順", "関連度順"]);
    expect(field).toHaveAccessibleDescription(/並び順を選んでいない一覧/);

    await user.selectOptions(field, "関連度順");
    await user.click(within(global).getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(getSettings(server.db).defaultSort).toBe("relevance"));
    expect(await screen.findByRole("status")).toHaveTextContent("全体設定を保存しました");
  });

  it("is followed at once by a list opened after the save", async () => {
    const server = makeServer();
    server.article(server.category().id, { title: "A story" });
    const { user } = renderApp({ server, route: "/settings" });
    const global = await section("全体設定");
    await waitFor(() => expect(within(global).getByLabelText("既定の並び順")).toHaveValue("newest"));

    await user.selectOptions(within(global).getByLabelText("既定の並び順"), "古い順");
    await user.click(within(global).getByRole("button", { name: "保存する" }));
    await waitFor(() => expect(getSettings(server.db).defaultSort).toBe("oldest"));
    await user.click(within(screen.getByRole("navigation", { name: "項目" })).getByRole("link", { name: /^未読/ }));

    await screen.findByRole("region", { name: "記事の一覧" });
    await waitFor(() => expect(viewInUse()).toContain("並び順：古い順"));
  });
});
