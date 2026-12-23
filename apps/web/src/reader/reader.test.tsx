import {
  createTopic,
  getArticle,
  insertArticle,
  insertFeed,
  listListViews,
  markArticlesRead,
  reviseArticle,
  setArticleFlags,
  updateListView,
} from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { back, failPaths, gate, makeServer, openViewGroup, renderApp, switchView, viewButton, viewInUse, viewItems, type TestServer } from "../testing/harness.tsx";
import { intersect, intersectionOptions, setFontSize } from "../testing/setup.ts";

const MINUTE = 60_000;
const nav = () => screen.getByRole("navigation", { name: "項目" });
const list = () => screen.getByRole("region", { name: "記事の一覧" });
const article = () => screen.getByRole("article", { name: "記事" });
const rowTitles = () => within(list()).getAllByRole("listitem").map((item) => item.querySelector("[data-title]")?.textContent);
/** The mark below the last row loaded, which loads the next page when it comes into view. */
const moreMark = () => list().querySelector<HTMLElement>("[data-load-more]");
const row = (title: RegExp) => within(list()).getByRole("link", { name: title }).closest("li")!;
/** The controls at the end of the article: star, read and the mark of a miss. */
const actions = async () => within(await screen.findByRole("group", { name: "記事の操作" }));
/** The small star and read controls on the line of details above the headline. */
const topActions = async () => within(await screen.findByRole("group", { name: "スターと既読" }));

/**
 * Makes a generated article one the reader read at noon and follow-ups then rewrote, the last time at `updatedAt`:
 * each note is kept at its time, and the article's note is the one written at `updatedAt`, if any.
 */
function rewrite(server: TestServer, id: number, notes: Array<[string, string]>, updatedAt: string) {
  const last = notes.find(([at]) => at === updatedAt)?.[1] ?? null;
  server.db
    .prepare("UPDATE articles SET revision = ?, updated_at = ?, update_note = ?, read_before_update_at = '2026-03-01T12:00:00.000Z' WHERE id = ?")
    .run(Math.max(notes.length, 1), updatedAt, last, id);
  for (const [at, note] of notes) {
    server.db.prepare("INSERT INTO article_update_notes (article_id, note, created_at) VALUES (?, ?, ?)").run(id, note, at);
  }
}

/** Adds articles one minute apart, so the last one is the newest. */
function articles(server: TestServer, categoryId: number, specs: Array<Parameters<TestServer["article"]>[1]>): number[] {
  return specs.map((spec) => {
    const id = server.article(categoryId, spec);
    server.clock.advance(MINUTE);
    return id;
  });
}

describe("the list that opens first", () => {
  it("shows the unread articles of every category, newest update first", async () => {
    const server = makeServer();
    const a = server.category("Security");
    const b = server.category("Tools");
    for (let index = 0; index < 20; index += 1) setArticleFlags(server.db, server.article(a.id), { isRead: true }, server.clock().toISOString());
    articles(server, a.id, [{ title: "One" }, { title: "Two" }]);
    articles(server, b.id, [{ title: "Three" }, { title: "Four" }, { title: "Five" }]);
    renderApp({ server });

    await screen.findByRole("link", { name: /Five/ });
    expect(rowTitles()).toEqual(["Five", "Four", "Three", "Two", "One"]);
    expect(screen.getByRole("heading", { level: 1, name: "未読" })).toBeInTheDocument();
  });

  it("says that nothing is unread and offers the full list", async () => {
    const server = makeServer();
    setArticleFlags(server.db, server.article(server.category().id, { title: "Read already" }), { isRead: true }, server.clock().toISOString());
    const { user } = renderApp({ server });

    expect(await screen.findByText("未読の記事はありません。")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "すべての記事を見る" }));
    expect(await screen.findByRole("link", { name: /Read already/ })).toBeInTheDocument();
  });

  it("says that there are no categories yet and points to the settings", async () => {
    renderApp();
    expect(await screen.findByText("カテゴリがまだありません。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "設定でカテゴリを追加する" })).toHaveAttribute("href", "/settings");
  });

  it("sends the buttons below the list's name when the name would keep less than six characters beside them", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "One" }]);
    renderApp({ server, width: 390 });

    // jsdom lays nothing out: the classes are what lets the row and the buttons wrap.
    const heading = await screen.findByRole("heading", { level: 1, name: "未読" });
    expect(heading).toHaveClass("min-w-0", "grow", "basis-[6em]", "truncate");
    expect(heading.parentElement).toHaveClass("flex-wrap");
    const buttons = screen.getByRole("button", { name: "読み直す" }).parentElement;
    expect(buttons).toHaveClass("flex-wrap");
    expect(buttons).not.toHaveClass("shrink-0");
  });

  it("keeps the header to one row: short words on the buttons, their names in full, and no row below for a list without actions of its own", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "One" }]);
    renderApp({ server });
    const heading = await screen.findByRole("heading", { level: 1, name: "未読" });

    // The words shown are short; the name read out and shown on hover says the action in full.
    const markAll = await screen.findByRole("button", { name: "すべて既読にする" });
    expect(markAll).toHaveTextContent(/^すべて既読$/);
    expect(markAll).toHaveAttribute("title", "すべて既読にする");
    const refresh = screen.getByRole("button", { name: "読み直す" });
    expect(refresh).toHaveTextContent("");
    expect(refresh).toHaveAttribute("title", "読み直す");
    expect(refresh.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    // The menu is the last of the buttons beside the name.
    expect(refresh.parentElement!.lastElementChild).toContainElement(viewButton());
    expect(viewInUse()).toBe("並び順：新しい順、形式：標準");
    // 未読 has nothing of its own: the row below the name holds nothing, and is hidden.
    const below = heading.parentElement!.nextElementSibling!;
    expect(below).toBeEmptyDOMElement();
    expect(below).toHaveClass("empty:hidden");
    expect(list().querySelector("[data-list-narrowed]")).toBeNull();
  });

  it("says below the name that only importance four and above is shown, and shows the rest again from there", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "Routine", importance: 3 }, { title: "Urgent", importance: 5 }]);
    const { user, path } = renderApp({ server });
    await screen.findByRole("link", { name: /Routine/ });
    expect(viewItems()).toEqual(["新しい順", "古い順", "関連度順", "標準", "タイトルのみ", "展開", "重要度4以上だけ"]);

    await switchView(user, "重要度4以上だけ");
    await waitFor(() => expect(rowTitles()).toEqual(["Urgent"]));
    const note = list().querySelector<HTMLElement>("[data-list-narrowed]")!;
    expect(note).toHaveTextContent("重要度4以上だけを表示しています");
    expect(viewInUse()).toBe("並び順：新しい順、形式：標準、重要度4以上だけ");
    expect(within(await openViewGroup(user, "表示する記事")).getByRole("menuitemcheckbox", { name: "重要度4以上だけ" })).toHaveAttribute("aria-checked", "true");
    await user.keyboard("{Escape}");

    await user.click(within(note).getByRole("button", { name: "絞り込みを解除" }));
    await waitFor(() => expect(rowTitles()).toEqual(["Urgent", "Routine"]));
    expect(path()).toBe("/unread");
    expect(list().querySelector("[data-list-narrowed]")).toBeNull();
  });
});

describe("choosing a view", () => {
  function seeded() {
    const server = makeServer();
    const a = server.category("Security");
    const b = server.category("Tools");
    const [aUnread, aRead, aStarred] = articles(server, a.id, [{ title: "A unread" }, { title: "A read" }, { title: "A starred" }]);
    articles(server, b.id, [{ title: "B unread" }]);
    setArticleFlags(server.db, aRead!, { isRead: true }, server.clock().toISOString());
    setArticleFlags(server.db, aStarred!, { isRead: true, starred: true }, server.clock().toISOString());
    return { server, a, aUnread: aUnread! };
  }

  it("shows the unread articles of the category that is chosen", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server });

    await user.click(await within(nav()).findByRole("link", { name: /Security/ }));

    await screen.findByRole("heading", { level: 1, name: "Security" });
    await waitFor(() => expect(rowTitles()).toEqual(["A unread"]));
  });

  it("adds the read articles when asked to", async () => {
    const { server } = seeded();
    const { user, path } = renderApp({ server, route: "/c/security" });
    await screen.findByRole("link", { name: /A unread/ });

    await switchView(user, "既読も表示");

    await waitFor(() => expect(rowTitles()).toEqual(["A starred", "A read", "A unread"]));
    expect(path()).toBe("/c/security?read=1");
  });

  it("shows starred articles whether read or not", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server });

    await user.click(await within(nav()).findByRole("link", { name: /^スター/ }));

    await waitFor(() => expect(rowTitles()).toEqual(["A starred"]));
  });

  it("shows the same category and article again after a reload", async () => {
    const { server, aUnread } = seeded();
    renderApp({ server, route: `/c/security/${aUnread}` });

    expect(await screen.findByRole("heading", { level: 2, name: "A unread" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Security" })).toBeInTheDocument();
    expect(within(list()).getByRole("link", { name: /A unread/ })).toHaveAttribute("aria-current", "true");
  });
});

describe("the link to the settings of the category", () => {
  it("is at the top of the list of a category and of its generated articles, and leads to its settings", async () => {
    const server = makeServer();
    const category = server.category("Security");
    server.article(category.id, { title: "Story" });
    const first = renderApp({ server, route: "/c/security" });

    await screen.findByRole("heading", { level: 1, name: "Security" });
    expect(within(list()).getByRole("link", { name: "カテゴリの設定" })).toHaveAttribute("href", `/settings/categories/${category.id}`);
    first.unmount();

    const { user, path } = renderApp({ server, route: "/c/security/generated" });
    await screen.findByRole("heading", { level: 1, name: "SecurityのAI生成" });
    await user.click(within(list()).getByRole("link", { name: "カテゴリの設定" }));
    await waitFor(() => expect(path()).toBe(`/settings/categories/${category.id}`));
    expect(await screen.findByRole("heading", { level: 1, name: "Security" })).toBeInTheDocument();
  });

  it("is at the top of the list of an event category", async () => {
    const server = makeServer();
    const category = server.category("Events", "event");
    renderApp({ server, route: "/c/events" });

    const events = await screen.findByRole("region", { name: "イベントの一覧" });
    expect(within(events).getByRole("link", { name: "カテゴリの設定" })).toHaveAttribute("href", `/settings/categories/${category.id}`);
  });

  it("is not on the lists that are not one category", async () => {
    const server = makeServer();
    const category = server.category("Security");
    server.article(category.id, { title: "Story" });
    const feed = insertFeed(server.db, { url: "https://x.example.org/feed.xml", title: "X", categoryId: category.id }, server.clock);
    const first = renderApp({ server, route: "/all" });
    await screen.findByRole("link", { name: /Story/ });
    expect(screen.queryByRole("link", { name: "カテゴリの設定" })).not.toBeInTheDocument();
    first.unmount();

    renderApp({ server, route: `/f/${feed.id}` });
    await screen.findByRole("heading", { level: 1, name: "X" });
    expect(screen.queryByRole("link", { name: "カテゴリの設定" })).not.toBeInTheDocument();
  });
});

describe("a row of the list", () => {
  it("shows the headline, one line of summary, the category, the time and the number of sources", async () => {
    const server = makeServer("2026-03-01T09:30:00.000Z");
    const category = server.category("Security");
    server.article(category.id, {
      title: "Vendor ships fix",
      summary: "A patch is out.",
      refs: ["https://example.org/1", "https://example.net/2", "https://example.com/3"],
    });
    renderApp({ server });

    const item = (await screen.findByRole("link", { name: /Vendor ships fix/ })).closest("li")!;
    expect(item).toHaveTextContent("A patch is out.");
    expect(item).toHaveTextContent("Security");
    expect(item).toHaveTextContent("09:30");
    expect(item).toHaveTextContent("出典3件");
  });

  it("marks unread rows as unread and read rows as read", async () => {
    const server = makeServer();
    const category = server.category();
    const [read] = articles(server, category.id, [{ title: "Read one" }, { title: "Unread one" }]);
    setArticleFlags(server.db, read!, { isRead: true }, server.clock().toISOString());
    renderApp({ server, route: "/all" });

    await screen.findByRole("link", { name: /Unread one/ });
    expect(row(/Unread one/)).toHaveAttribute("data-read", "false");
    expect(row(/Read one/)).toHaveAttribute("data-read", "true");
  });

  it("marks importance four and five, and nothing below", async () => {
    const server = makeServer();
    const category = server.category();
    articles(server, category.id, [
      { title: "Routine", importance: 3 },
      { title: "Notable", importance: 4 },
      { title: "Urgent", importance: 5 },
    ]);
    renderApp({ server });

    await screen.findByRole("link", { name: /Urgent/ });
    expect(row(/Urgent/)).toHaveAttribute("data-importance", "5");
    expect(row(/Notable/)).toHaveAttribute("data-importance", "4");
    expect(row(/Routine/)).not.toHaveAttribute("data-importance");
  });

  it("puts the importance into the name of the row, for people who cannot see the mark", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "Urgent", importance: 5 }, { title: "Routine", importance: 3 }]);
    renderApp({ server });

    expect(await screen.findByRole("link", { name: /重要度5.*Urgent/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Routine/ })).not.toHaveAccessibleName(/重要度/);
  });

  it("says 未読 before the importance on an unread row, and nothing on a read one", async () => {
    const server = makeServer();
    const [read] = articles(server, server.category().id, [{ title: "Read one" }, { title: "Unread one", importance: 4 }]);
    setArticleFlags(server.db, read!, { isRead: true }, server.clock().toISOString());
    renderApp({ server, route: "/all" });

    expect(await screen.findByRole("link", { name: /^未読。重要度4。Unread one/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Read one/ })).not.toHaveAccessibleName(/未読/);
  });

  it("draws the line at the right edge of the selected row only", async () => {
    const server = makeServer();
    const [, newer] = articles(server, server.category().id, [{ title: "Older story" }, { title: "Newer story" }]);
    renderApp({ server, route: `/all/${newer}` });

    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    expect(row(/Newer story/).querySelector("[data-selected-mark]")).toHaveAttribute("aria-hidden", "true");
    expect(row(/Older story/).querySelector("[data-selected-mark]")).toBeNull();
  });

  it("labels an updated article and an unconfirmed one", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Rumour", unconfirmed: true });
    server.db.prepare("UPDATE articles SET revision = 1 WHERE id = ?").run(id);
    renderApp({ server });

    await screen.findByRole("link", { name: /Rumour/ });
    expect(row(/Rumour/)).toHaveTextContent("更新");
    expect(row(/Rumour/)).toHaveTextContent("未確認");
  });

  it("shows what the last update added in place of the summary, read or not", async () => {
    const server = makeServer();
    const category = server.category();
    const [, updated, read] = articles(server, category.id, [
      { title: "Plain story", summary: "Plain summary." },
      { title: "Updated story", summary: "Old summary." },
      { title: "Read story", summary: "Read summary." },
    ]);
    const note = server.db.prepare("UPDATE articles SET revision = 1, update_note = ? WHERE id = ?");
    note.run("価格が発表されました。", updated!);
    note.run("日程が決まりました。", read!);
    setArticleFlags(server.db, read!, { isRead: true }, server.clock().toISOString());
    renderApp({ server, route: "/all" });

    await screen.findByRole("link", { name: /Updated story/ });
    expect(row(/Updated story/)).toHaveTextContent("更新：価格が発表されました。");
    expect(row(/Updated story/)).not.toHaveTextContent("Old summary.");
    expect(row(/Updated story/).querySelector("[data-update-note]")).toHaveClass("line-clamp-1");
    expect(row(/Read story/)).toHaveTextContent("更新：日程が決まりました。");
    expect(row(/Read story/)).not.toHaveTextContent("Read summary.");
    expect(row(/Plain story/)).toHaveTextContent("Plain summary.");
  });

  it("shows the excerpt of a search hit rather than what the last update added", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Battery plant", summary: "新しい電池の工場ができた。" });
    server.db.prepare("UPDATE articles SET revision = 1, update_note = '稼働の時期が決まりました。' WHERE id = ?").run(id);
    renderApp({ server, route: `/search?q=${encodeURIComponent("電池")}` });

    await screen.findByRole("link", { name: /Battery plant/ });
    expect(row(/Battery plant/)).toHaveTextContent("電池の工場");
    expect(row(/Battery plant/)).not.toHaveTextContent("稼働の時期が決まりました。");
  });
});

describe("narrowing and paging", () => {
  it("shows only importance four and above when asked to", async () => {
    const server = makeServer();
    const category = server.category();
    articles(server, category.id, [
      ...Array.from({ length: 6 }, (_unused, index) => ({ title: `Routine ${index}`, importance: 3 })),
      { title: "Notable A", importance: 4 },
      { title: "Notable B", importance: 4 },
      { title: "Urgent", importance: 5 },
    ]);
    const { user, path } = renderApp({ server });
    await screen.findByRole("link", { name: /Urgent/ });

    await switchView(user, "重要度4以上だけ");

    await waitFor(() => expect(rowTitles()).toEqual(["Urgent", "Notable B", "Notable A"]));
    expect(path()).toBe("/unread?min=4");
  });

  it("says that the importance filter leaves nothing, and takes the filter off on request", async () => {
    const server = makeServer();
    articles(server, server.category("Security").id, [{ title: "Routine", importance: 3 }]);
    const { user, path } = renderApp({ server, route: "/c/security?min=4" });

    expect(await screen.findByText("重要度4以上の記事はありません。")).toBeInTheDocument();
    expect(screen.queryByText(/既読も表示すると/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "絞り込みを外す" }));

    expect(await screen.findByRole("link", { name: /Routine/ })).toBeInTheDocument();
    expect(viewInUse()).not.toContain("重要度4以上だけ");
    expect(path()).toBe("/c/security");
  });

  it("says the same in 未読, in place of the link to the full list", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "Routine", importance: 3 }]);
    renderApp({ server, route: "/unread?min=4" });

    expect(await screen.findByText("重要度4以上の記事はありません。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "絞り込みを外す" })).toBeInTheDocument();
    expect(screen.queryByText("未読の記事はありません。")).not.toBeInTheDocument();
  });

  it("does not suggest showing read articles when they are shown already", async () => {
    const server = makeServer();
    server.category("Security");
    renderApp({ server, route: "/c/security?read=1" });

    expect(await screen.findByText("ここに出す記事はありません。")).toBeInTheDocument();
    expect(screen.queryByText(/既読も表示すると/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "絞り込みを外す" })).not.toBeInTheDocument();
  });

  describe("further articles", () => {
    const more = () => moreMark()!;
    const lastRow = () => within(list()).getAllByRole("listitem").at(-1)!;
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    function hundredTwenty() {
      const server = makeServer();
      const category = server.category();
      for (let index = 0; index < 120; index += 1) {
        server.article(category.id, { title: `Story ${index}` });
        if (index % 3 === 0) server.clock.advance(MINUTE);
      }
      return server;
    }

    it("stays at the first 50 while the end of the list is far off", async () => {
      renderApp({ server: hundredTwenty() });
      await screen.findByRole("link", { name: /Story 119/ });
      await sleep(50);
      expect(rowTitles()).toHaveLength(50);
    });

    it("loads until all 120 are shown once when the end comes near, and then offers nothing more", async () => {
      renderApp({ server: hundredTwenty() });
      await screen.findByRole("link", { name: /Story 119/ });

      // The pages are shorter than the view here: the end stays in view, and the pages keep coming.
      act(() => intersect(more()));
      await waitFor(() => expect(rowTitles()).toHaveLength(120));

      expect(new Set(rowTitles()).size).toBe(120);
      expect(list().querySelector("[data-load-more]")).toBeNull();
      expect(within(list()).queryByRole("button", { name: "さらに読み込む" })).not.toBeInTheDocument();
    });

    it("starts a list's height before the end", async () => {
      renderApp({ server: hundredTwenty() });
      await screen.findByRole("link", { name: /Story 119/ });

      await waitFor(() =>
        expect(intersectionOptions(more())).toEqual([{ root: list().querySelector("[data-list-scroll]"), rootMargin: "0px 0px 100% 0px" }]),
      );
    });

    it("puts the mark right after the last row, above the room for reading by scrolling", async () => {
      window.localStorage.setItem("smarternews.scrollRead", "on");
      renderApp({ server: hundredTwenty() });
      await screen.findByRole("link", { name: /Story 119/ });
      const room = list().querySelector("[data-scroll-read-room]");

      expect(room).not.toBeNull();
      expect(lastRow().compareDocumentPosition(more()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(more().compareDocumentPosition(room!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("says that it is loading, without the button, while the next page is on its way", async () => {
      const waiting = gate();
      renderApp({ server: hundredTwenty(), hold: (request) => (request.includes("cursor=") ? waiting.wait : undefined) });
      await screen.findByRole("link", { name: /Story 119/ });

      act(() => intersect(more()));

      expect(await within(list()).findByText("読み込み中…")).toBeInTheDocument();
      expect(within(list()).queryByRole("button", { name: "さらに読み込む" })).not.toBeInTheDocument();
      waiting.open();
      await waitFor(() => expect(rowTitles()).toHaveLength(120));
      expect(within(list()).queryByText("読み込み中…")).not.toBeInTheDocument();
    });

    it("tells of a failure at the end, not at the top, loads no more by itself, and tries again with the button", async () => {
      let down = false;
      const { user, requests } = renderApp({ server: hundredTwenty(), offline: () => down });
      await screen.findByRole("link", { name: /Story 119/ });

      down = true;
      act(() => intersect(more()));

      expect(await within(list()).findByText("続きを読み込めませんでした")).toBeInTheDocument();
      expect(within(list()).getAllByRole("alert")).toHaveLength(1);
      expect(within(list()).queryByRole("button", { name: "再試行" })).not.toBeInTheDocument();
      expect(lastRow().compareDocumentPosition(within(list()).getByRole("button", { name: "さらに読み込む" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      const asked = requests.length;
      act(() => intersect(more(), false));
      act(() => intersect(more()));
      await sleep(100);
      expect(requests).toHaveLength(asked);

      down = false;
      await user.click(within(list()).getByRole("button", { name: "さらに読み込む" }));
      await waitFor(() => expect(rowTitles()).toHaveLength(120));
      expect(within(list()).queryByText("続きを読み込めませんでした")).not.toBeInTheDocument();
    });

    it("loads one page for one scroll to the end, when the page pushes the end out of view", async () => {
      const server = makeServer();
      const category = server.category();
      for (let index = 0; index < 120; index += 1) server.article(category.id, { title: `Story ${index}` });
      // As over a network, an answer takes a while: the list is drawn while the page is on its way.
      const answer = server.app.request.bind(server.app);
      vi.spyOn(server.app, "request").mockImplementation(async (...args: Parameters<typeof answer>) => {
        await sleep(20);
        return answer(...args);
      });
      const { requests } = renderApp({ server });
      await screen.findByRole("link", { name: /Story 119/ });

      act(() => intersect(more(), true, { stays: false }));
      await waitFor(() => expect(rowTitles()).toHaveLength(100));
      await sleep(200);

      expect(rowTitles()).toHaveLength(100);
      expect(requests.filter((request) => request.includes("cursor="))).toHaveLength(1);
    });
  });

  it("shows another list from its top, wherever the last one was scrolled to", async () => {
    const server = makeServer();
    const security = server.category("Security");
    const tools = server.category("Tools");
    articles(server, security.id, [{ title: "Security story" }]);
    articles(server, tools.id, [{ title: "Tools story" }]);
    const { user } = renderApp({ server, route: "/c/security" });
    await screen.findByRole("link", { name: /Security story/ });
    const pane = list().querySelector<HTMLElement>("[data-list-scroll]")!;
    pane.scrollTop = 500;

    await user.click(within(nav()).getByRole("link", { name: /^Tools/ }));

    await screen.findByRole("link", { name: /Tools story/ });
    expect(list().querySelector<HTMLElement>("[data-list-scroll]")!.scrollTop).toBe(0);
  });

  it("offers mark all as read while unread articles wait on pages not loaded yet", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const ids: number[] = [];
    for (let index = 0; index < 120; index += 1) {
      ids.push(server.article(category.id, { title: `Story ${index}` }));
      server.clock.advance(MINUTE);
    }
    // The newest 50, the first page, are read already; the 70 older ones are not.
    for (const id of ids.slice(70)) setArticleFlags(server.db, id, { isRead: true }, server.clock().toISOString());
    const { user } = renderApp({ server, route: "/c/security?read=1" });
    await screen.findByRole("link", { name: /Story 119/ });
    expect(rowTitles()).toHaveLength(50);
    expect(screen.getByRole("button", { name: "すべて既読にする" })).toBeInTheDocument();

    await user.keyboard("{Shift>}A{/Shift}");

    await waitFor(() => expect(ids.slice(0, 70).every((id) => getArticle(server.db, id).isRead)).toBe(true));
  });
});

describe("moving past the last article loaded", () => {
  /** 51 articles, listed newest first as "Story 51" down to "Story 1": the first page ends at Story 2. */
  function seeded() {
    const server = makeServer();
    const category = server.category();
    const ids = articles(
      server,
      category.id,
      Array.from({ length: 51 }, (_, index) => ({ title: `Story ${index + 1}` })),
    );
    return { server, ids };
  }

  it("loads the next page with j and opens its first article", async () => {
    const { server, ids } = seeded();
    const { user, path } = renderApp({ server, route: `/all/${ids[1]}` });
    await screen.findByRole("heading", { level: 2, name: "Story 2" });
    await within(list()).findByRole("link", { name: /Story 2(?!\d)/ });

    await user.keyboard("j");

    expect(await screen.findByRole("heading", { level: 2, name: "Story 1" })).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[0]}`);
    expect(rowTitles()).toHaveLength(51);
  });

  it("does the same with Space at the end of the body", async () => {
    const { server, ids } = seeded();
    const { user, path } = renderApp({ server, route: `/all/${ids[1]}` });
    await screen.findByRole("heading", { level: 2, name: "Story 2" });
    await within(list()).findByRole("link", { name: /Story 2(?!\d)/ });

    await user.keyboard(" ");

    expect(await screen.findByRole("heading", { level: 2, name: "Story 1" })).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[0]}`);
  });

  it("does the same with 次の記事 on a narrow screen", async () => {
    const { server, ids } = seeded();
    const { user, path } = renderApp({ server, route: `/all/${ids[1]}`, width: 390 });
    await screen.findByRole("heading", { level: 2, name: "Story 2" });

    const moves = await screen.findByRole("navigation", { name: "記事の移動" });
    await user.click(within(moves).getByRole("button", { name: /次の記事/ }));

    expect(await screen.findByRole("heading", { level: 2, name: "Story 1" })).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[0]}`);
  });

  it("stays on the article when the next page could not be loaded", async () => {
    const { server, ids } = seeded();
    let offline = false;
    const { user, path } = renderApp({ server, route: `/all/${ids[1]}`, offline: () => offline });
    await screen.findByRole("heading", { level: 2, name: "Story 2" });
    await within(list()).findByRole("link", { name: /Story 2(?!\d)/ });

    offline = true;
    await user.keyboard("j");

    expect(await within(list()).findByText("続きを読み込めませんでした")).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[1]}`);
  });

  it("stays on the last article when there is nothing more", async () => {
    const { server, ids } = seeded();
    const { user, path } = renderApp({ server, route: `/all/${ids[0]}` });
    await screen.findByRole("heading", { level: 2, name: "Story 1" });
    await waitFor(() => expect(within(list()).getAllByRole("listitem")).toHaveLength(50));
    act(() => intersect(moreMark()!));
    await within(list()).findByRole("link", { name: /Story 1(?!\d)/ });

    await user.keyboard("j");
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(path()).toBe(`/all/${ids[0]}`);
    expect(screen.getByRole("heading", { level: 2, name: "Story 1" })).toBeInTheDocument();
  });

  const failed = "続きを読み込めませんでした。もう一度試してください。";

  it("stays on the article and says so when the next page fails to load with j", async () => {
    const { server, ids } = seeded();
    let offline = false;
    const { user, path } = renderApp({ server, route: `/all/${ids[1]}`, offline: () => offline });
    await screen.findByRole("heading", { level: 2, name: "Story 2" });
    await within(list()).findByRole("link", { name: /Story 2(?!\d)/ });

    offline = true;
    await user.keyboard("j");

    expect(await screen.findByText(failed)).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[1]}`);
    expect(screen.getByRole("heading", { level: 2, name: "Story 2" })).toBeInTheDocument();

    offline = false;
    await user.keyboard("j");
    expect(await screen.findByRole("heading", { level: 2, name: "Story 1" })).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[0]}`);
  });

  it("stays on the article and says so when the next page fails to load with Space", async () => {
    const { server, ids } = seeded();
    let offline = false;
    const { user, path } = renderApp({ server, route: `/all/${ids[1]}`, offline: () => offline });
    await screen.findByRole("heading", { level: 2, name: "Story 2" });
    await within(list()).findByRole("link", { name: /Story 2(?!\d)/ });

    offline = true;
    await user.keyboard(" ");

    expect(await screen.findByText(failed)).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[1]}`);
    expect(screen.getByRole("heading", { level: 2, name: "Story 2" })).toBeInTheDocument();
  });

  it("does not open the first article of the second page when the third fails to load", async () => {
    const server = makeServer();
    const ids = articles(
      server,
      server.category().id,
      Array.from({ length: 101 }, (_, index) => ({ title: `Story ${index + 1}` })),
    );
    let offline = false;
    const { user, path } = renderApp({ server, route: `/all/${ids[52]}`, offline: () => offline });
    await screen.findByRole("heading", { level: 2, name: "Story 53" });
    act(() => intersect(moreMark()!, true, { stays: false }));
    await within(list()).findByRole("link", { name: /Story 2(?!\d)/ });
    await user.click(within(list()).getByRole("link", { name: /Story 2(?!\d)/ }));
    await screen.findByRole("heading", { level: 2, name: "Story 2" });

    offline = true;
    await user.keyboard("j");

    expect(await screen.findByText(failed)).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[1]}`);
    expect(screen.getByRole("heading", { level: 2, name: "Story 2" })).toBeInTheDocument();
  });

  it("does not take the reader back to the list left while the next page was loading", async () => {
    const server = makeServer();
    const ids = articles(
      server,
      server.category("News").id,
      Array.from({ length: 51 }, (_, index) => ({ title: `Story ${index + 1}` })),
    );
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const request = server.app.request.bind(server.app);
    vi.spyOn(server.app, "request").mockImplementation((input, ...rest) =>
      String(input).includes("cursor=") ? held.then(() => request(input, ...rest)) : request(input, ...rest),
    );
    const { user, path } = renderApp({ server, route: `/all/${ids[1]}` });
    await screen.findByRole("heading", { level: 2, name: "Story 2" });
    await within(list()).findByRole("link", { name: /Story 2(?!\d)/ });

    await user.keyboard("j");
    await user.click(within(nav()).getByRole("link", { name: /News/ }));
    await waitFor(() => expect(path()).toBe("/c/news"));
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    expect(path()).toBe("/c/news");
    expect(screen.queryByText(failed)).not.toBeInTheDocument();
  });
});

describe("moving through a long list", () => {
  it("draws again only the rows whose selection changed, not every row", async () => {
    const server = makeServer();
    const ids = articles(
      server,
      server.category().id,
      Array.from({ length: 40 }, (_, index) => ({ title: `Story ${index + 1}` })),
    );
    const { user, path } = renderApp({ server, route: "/all" });
    await waitFor(() => expect(rowTitles()).toHaveLength(40));
    await user.keyboard("j");
    await screen.findByRole("heading", { level: 2, name: "Story 40" });
    await waitFor(() => expect(row(/Story 40(?!\d)/)).toHaveAttribute("data-read", "true"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const formatted = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    onTestFinished(() => formatted.mockRestore());

    await user.keyboard("j");

    expect(await screen.findByRole("heading", { level: 2, name: "Story 39" })).toBeInTheDocument();
    expect(path()).toBe(`/all/${ids[38]}`);
    await waitFor(() => expect(row(/Story 39(?!\d)/)).toHaveAttribute("data-read", "true"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Each row that is drawn formats its time, so drawing every row would format at least 40 times.
    expect(formatted.mock.calls.length).toBeLessThan(40);
    expect(within(row(/Story 39(?!\d)/)).getByRole("link")).toHaveAttribute("aria-current", "true");
    expect(row(/Story 39(?!\d)/).querySelector("[data-selected-mark]")).not.toBeNull();
    expect(within(row(/Story 40(?!\d)/)).getByRole("link")).not.toHaveAttribute("aria-current");
    expect(row(/Story 40(?!\d)/).querySelector("[data-selected-mark]")).toBeNull();
    expect(row(/Story 40(?!\d)/)).toHaveAttribute("data-read", "true");
    expect(row(/Story 38(?!\d)/)).toHaveAttribute("data-read", "false");
  }, 30_000);
});

describe("the end of the list", () => {
  const END = "一覧の最後です";
  const end = () => list().querySelector<HTMLElement>("[data-list-end]");
  /** What a screen reader is told, out of sight. */
  const said = () => document.querySelector<HTMLElement>("[data-list-end-said]")!;
  const onward = "未読のある次の項目を開く";

  /** Three unread articles in Security, "Story 3" first, and one in Tools, the entry below it. */
  function seeded() {
    const server = makeServer();
    const security = server.category("Security");
    const tools = server.category("Tools");
    const ids = articles(server, security.id, [{ title: "Story 1" }, { title: "Story 2" }, { title: "Story 3" }]);
    articles(server, tools.id, [{ title: "Tool news" }]);
    return { server, last: ids[0]!, first: ids[2]! };
  }

  /** jsdom lays nothing out: the list shows 200px, and the end of the list is 40px tall, 500px down. */
  function layOut(): HTMLElement {
    const pane = list().querySelector<HTMLElement>("[data-list-scroll]")!;
    Object.defineProperty(pane, "clientHeight", { configurable: true, value: 200 });
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const [top, height] = this.hasAttribute("data-list-end") ? [500 - pane.scrollTop, 40] : [0, 200];
      return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) };
    });
    onTestFinished(() => rect.mockRestore());
    return pane;
  }

  it("says so below the last row, and only once nothing more waits", async () => {
    const server = makeServer();
    const category = server.category();
    articles(
      server,
      category.id,
      Array.from({ length: 51 }, (_, index) => ({ title: `Story ${index + 1}` })),
    );
    renderApp({ server, route: "/all" });
    await screen.findByRole("link", { name: /Story 51/ });
    expect(end()).toBeNull();

    act(() => intersect(moreMark()!));

    await waitFor(() => expect(rowTitles()).toHaveLength(51));
    expect(end()).toHaveTextContent(END);
    expect(list().querySelector("ul")!.compareDocumentPosition(end()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says nothing of an end in a list without articles", async () => {
    const server = makeServer();
    server.category();
    renderApp({ server });
    await screen.findByText("未読の記事はありません。");
    expect(end()).toBeNull();
  });

  it("offers the next entry that has unread articles, and opens it", async () => {
    const { server } = seeded();
    const { user, path } = renderApp({ server, route: "/c/security" });
    await screen.findByRole("link", { name: /Story 3/ });

    await user.click(await within(end()!).findByRole("button", { name: onward }));

    expect(await screen.findByRole("heading", { level: 1, name: "Tools" })).toBeInTheDocument();
    expect(path()).toBe("/c/tools");
    // Nothing with unread articles comes below Tools.
    await screen.findByRole("link", { name: /Tool news/ });
    expect(end()).toHaveTextContent(END);
    expect(within(end()!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("only says so in a view at the top, which leads nowhere", async () => {
    const { server } = seeded();
    renderApp({ server, route: "/unread" });
    await screen.findByRole("link", { name: /Story 3/ });
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^Tools/ })).toHaveTextContent("1"));

    expect(end()).toHaveTextContent(END);
    expect(within(end()!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("stays on the last article with j, brings the end into view and tells a screen reader", async () => {
    const { server, last } = seeded();
    const { user, path } = renderApp({ server, route: `/c/security/${last}?read=1` });
    await screen.findByRole("heading", { level: 2, name: "Story 1" });
    await within(list()).findByRole("link", { name: /Story 1/ });
    const pane = layOut();
    expect(said()).toBeEmptyDOMElement();

    await user.keyboard("j");

    expect(said()).toHaveTextContent(END);
    expect(said()).toHaveAttribute("aria-live", "polite");
    expect(pane.scrollTop).toBe(340);
    expect(path()).toBe(`/c/security/${last}?read=1`);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // Another article is no end: nothing is left to be read out again.
    await user.keyboard("k");
    await screen.findByRole("heading", { level: 2, name: "Story 2" });
    expect(said()).toBeEmptyDOMElement();
  });

  it("does the same with Space at the end of the body", async () => {
    const { server, last } = seeded();
    const { user, path } = renderApp({ server, route: `/c/security/${last}?read=1` });
    await screen.findByRole("heading", { level: 2, name: "Story 1" });
    await within(list()).findByRole("link", { name: /Story 1/ });

    await user.keyboard(" ");

    expect(said()).toHaveTextContent(END);
    expect(path()).toBe(`/c/security/${last}?read=1`);
  });

  it("says nothing with k on the first article", async () => {
    const { server, first } = seeded();
    const { user, path } = renderApp({ server, route: `/c/security/${first}?read=1` });
    await screen.findByRole("heading", { level: 2, name: "Story 3" });
    await within(list()).findByRole("link", { name: /Story 3/ });

    await user.keyboard("k");

    expect(said()).toBeEmptyDOMElement();
    expect(path()).toBe(`/c/security/${first}?read=1`);
  });

  it("says so at the end of the body of the last article on a narrow screen, with the way on", async () => {
    const { server, last } = seeded();
    const { user, path } = renderApp({ server, route: `/c/security/${last}?read=1`, width: 390 });
    await screen.findByRole("heading", { level: 2, name: "Story 1" });

    const moves = await screen.findByRole("navigation", { name: "記事の移動" });
    expect(await within(moves).findByText(END)).toBeInTheDocument();
    expect(within(moves).getByRole("link", { name: /前の記事/ })).toBeInTheDocument();
    expect(within(moves).queryByText("次の記事")).not.toBeInTheDocument();
    await user.click(await within(moves).findByRole("button", { name: onward }));

    expect(await screen.findByRole("heading", { level: 1, name: "Tools" })).toBeInTheDocument();
    expect(path()).toBe("/c/tools");
  });

  it("only says so there when the list leads nowhere", async () => {
    const { server, last } = seeded();
    renderApp({ server, route: `/all/${last}`, width: 390 });
    await screen.findByRole("heading", { level: 2, name: "Story 1" });

    const moves = await screen.findByRole("navigation", { name: "記事の移動" });
    expect(await within(moves).findByText(END)).toBeInTheDocument();
    expect(within(moves).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("reading an article", () => {
  it("sets the article in one column of up to 52 characters, in the middle of its pane", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Wide screen", impact: "What it means.", body: "Body text." });
    renderApp({ server, route: `/unread/${id}` });

    const article = await screen.findByRole("article", { name: "記事" });
    await within(article).findByRole("heading", { name: "Wide screen" });
    const column = article.firstElementChild!;
    // The limit is counted in characters of the body text, so the column carries the body's type.
    expect(column).toHaveClass("mx-auto", "w-full", "max-w-measure-article", "type-body-lg");
    // Nothing inside is held to the narrower limit that forms use: every block is as wide as the column.
    expect(column.querySelector(".max-w-measure")).toBeNull();
  });

  it("shows the headline, the category, the time, the importance, the body and every source", async () => {
    const server = makeServer("2026-03-01T09:30:00.000Z");
    const category = server.category("Security");
    const id = server.article(category.id, {
      title: "Vendor ships fix",
      body: "The vendor **shipped** a fix.\n\nAdministrators should update.",
      importance: 4,
      refs: ["https://example.org/advisory", "https://example.net/report"],
    });
    renderApp({ server, route: `/all/${id}` });

    await screen.findByRole("heading", { level: 2, name: "Vendor ships fix" });
    expect(article()).toHaveTextContent("Security");
    expect(article()).toHaveTextContent("2026年3月1日 09:30");
    expect(article()).toHaveTextContent("重要度 4");
    expect(within(article()).getByText("shipped").tagName).toBe("STRONG");
    expect(article()).toHaveTextContent("Administrators should update.");
    const sources = within(within(article()).getByRole("region", { name: "出典" })).getAllByRole("link");
    expect(sources.map((link) => link.getAttribute("href"))).toEqual(["https://example.org/advisory", "https://example.net/report"]);
    for (const link of sources) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    }
    expect(within(article()).getByRole("region", { name: "出典" })).toHaveTextContent("Example");
  });

  it("puts what the story means for the reader before the body", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Flaw", impact: "Update this week.", body: "Body text here." });
    renderApp({ server, route: `/all/${id}` });

    const impact = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "読み手への影響" });
    expect(impact).toHaveTextContent("Update this week.");
    const body = within(article()).getByText("Body text here.");
    expect(impact.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("warns before the body that an article is unconfirmed", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Rumour", unconfirmed: true, body: "Body text here." });
    renderApp({ server, route: `/all/${id}` });

    const note = await screen.findByText(/噂や非公式の情報に基づいています/);
    expect(note.compareDocumentPosition(within(article()).getByText("Body text here.")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows markup inside the body as text and runs none of it", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, {
      title: "Hostile",
      body: 'Before <script>window.hacked = true</script> <img src=x onerror="window.hacked = true"> after.\n\n[click](javascript:window.hacked=true)',
    });
    renderApp({ server, route: `/all/${id}` });

    await screen.findByRole("heading", { level: 2, name: "Hostile" });
    await waitFor(() => expect(article()).toHaveTextContent("window.hacked = true"));
    expect(article().querySelector("script")).toBeNull();
    expect(article().querySelector("img")).toBeNull();
    expect(article().querySelector('a[href^="javascript"]')).toBeNull();
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
  });

  it("links back to the earlier article of the same story", async () => {
    const server = makeServer();
    const category = server.category();
    const earlier = server.article(category.id, { title: "Flaw disclosed" });
    server.clock.advance(7 * 24 * 60 * MINUTE);
    const later = insertArticle(server.db, {
      categoryId: category.id,
      kind: "news",
      title: "Lawsuit filed",
      summary: "s",
      body: "b",
      impact: null,
      importance: 3,
      unconfirmed: false,
      snippetOnly: false,
      event: null,
      now: server.clock().toISOString(),
      previousArticleId: earlier,
      refs: [],
      topicIds: [],
    });
    const { user } = renderApp({ server, route: `/all/${later}` });

    await user.click(await within(await screen.findByRole("article", { name: "記事" })).findByRole("link", { name: "Flaw disclosed" }));

    expect(await screen.findByRole("heading", { level: 2, name: "Flaw disclosed" })).toBeInTheDocument();
  });

  it("lists the whole chain of earlier articles, newest first, with the day each was first published", async () => {
    const server = makeServer("2026-03-01T09:30:00.000Z");
    const category = server.category();
    const write = (title: string, previousArticleId: number | null) => {
      const id = insertArticle(server.db, {
        categoryId: category.id,
        kind: "news",
        title,
        summary: "s",
        body: "b",
        impact: null,
        importance: 3,
        unconfirmed: false,
        snippetOnly: false,
        event: null,
        now: server.clock().toISOString(),
        previousArticleId,
        refs: [],
        topicIds: [],
      });
      server.clock.advance(7 * 24 * 60 * MINUTE);
      return id;
    };
    const first = write("Flaw disclosed", null);
    const second = write("Patch released", first);
    const third = write("Lawsuit filed", second);
    const { user } = renderApp({ server, route: `/all/${third}` });

    const chain = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "この話題の前の記事" });
    const items = within(chain).getAllByRole("listitem");
    expect(items.map((item) => within(item).getByRole("link").textContent)).toEqual(["Patch released", "Flaw disclosed"]);
    expect(items[0]).toHaveTextContent("2026年3月8日");
    expect(items[1]).toHaveTextContent("2026年3月1日");

    await user.click(within(chain).getByRole("link", { name: "Flaw disclosed" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Flaw disclosed" })).toBeInTheDocument();
  });

  describe("the later articles of a story", () => {
    function story() {
      const server = makeServer("2026-03-01T09:30:00.000Z");
      const category = server.category();
      const write = (title: string, previousArticleId: number | null) => {
        const id = insertArticle(server.db, {
          categoryId: category.id,
          kind: "news",
          title,
          summary: "s",
          body: "b",
          impact: null,
          importance: 3,
          unconfirmed: false,
          snippetOnly: false,
          event: null,
          now: server.clock().toISOString(),
          previousArticleId,
          refs: [],
          topicIds: [],
        });
        server.clock.advance(7 * 24 * 60 * MINUTE);
        return id;
      };
      const first = write("Flaw disclosed", null);
      const second = write("Patch released", first);
      const third = write("Lawsuit filed", second);
      return { server, first, second, third };
    }

    it("lists the later articles, newest first, with the day each was first published, and opens one", async () => {
      const { server, first } = story();
      const { user } = renderApp({ server, route: `/all/${first}` });

      const chain = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "この話題のその後の記事" });
      const items = within(chain).getAllByRole("listitem");
      expect(items.map((item) => within(item).getByRole("link").textContent)).toEqual(["Lawsuit filed", "Patch released"]);
      expect(items[0]).toHaveTextContent("2026年3月15日");
      expect(items[1]).toHaveTextContent("2026年3月8日");

      await user.click(within(chain).getByRole("link", { name: "Lawsuit filed" }));
      expect(await screen.findByRole("heading", { level: 2, name: "Lawsuit filed" })).toBeInTheDocument();
    });

    it("has no such section on the newest article of the story", async () => {
      const { server, third } = story();
      renderApp({ server, route: `/all/${third}` });

      const article = await screen.findByRole("article", { name: "記事" });
      expect(await within(article).findByRole("region", { name: "この話題の前の記事" })).toBeInTheDocument();
      expect(within(article).queryByRole("region", { name: "この話題のその後の記事" })).not.toBeInTheDocument();
    });

    it("marks the row of a starred article while a later article is unread", async () => {
      const { server, first, second, third } = story();
      setArticleFlags(server.db, first, { starred: true, isRead: true }, server.clock().toISOString());
      setArticleFlags(server.db, second, { isRead: true }, server.clock().toISOString());
      const view = renderApp({ server, route: "/starred" });

      const row = (await screen.findByRole("link", { name: /Flaw disclosed/ })).closest("li")!;
      expect(within(row).getByText("続報あり")).toBeInTheDocument();
      view.unmount();

      setArticleFlags(server.db, third, { isRead: true }, server.clock().toISOString());
      renderApp({ server, route: "/starred" });
      const readRow = (await screen.findByRole("link", { name: /Flaw disclosed/ })).closest("li")!;
      expect(within(readRow).queryByText("続報あり")).not.toBeInTheDocument();
    });
  });

  it("puts what the last update added after the headline and before the impact", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Flaw", impact: "Update this week.", body: "Body text here." });
    rewrite(server, id, [["2026-03-01T13:00:00.000Z", "修正版が公開されました。"]], "2026-03-01T13:00:00.000Z");
    renderApp({ server, route: `/all/${id}` });

    const note = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "今回の更新で加わったこと" });
    expect(note).toHaveTextContent("今回の更新で加わったこと");
    expect(note).toHaveTextContent("修正版が公開されました。");
    expect(within(note).queryByRole("list")).not.toBeInTheDocument();
    const heading = within(article()).getByRole("heading", { level: 2, name: "Flaw" });
    const impact = within(article()).getByRole("region", { name: "読み手への影響" });
    expect(heading.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(note.compareDocumentPosition(impact) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lists what every update since the reader last read the article added, oldest first, with its time", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Flaw", impact: "Update this week.", body: "Body text here." });
    rewrite(
      server,
      id,
      [
        ["2026-03-01T13:00:00.000Z", "修正版が公開されました。"],
        ["2026-03-01T14:05:00.000Z", "勧告が改訂されました。"],
      ],
      "2026-03-01T14:05:00.000Z",
    );
    renderApp({ server, route: `/all/${id}` });

    const notes = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "前回読んでから加わったこと" });
    expect(within(notes).getByRole("heading", { level: 3 })).toHaveTextContent("前回読んでから加わったこと");
    const items = within(notes).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("2026年3月1日 13:00");
    expect(items[0]).toHaveTextContent("修正版が公開されました。");
    expect(items[1]).toHaveTextContent("2026年3月1日 14:05");
    expect(items[1]).toHaveTextContent("勧告が改訂されました。");
    expect(items[1]!.querySelector("time")).toHaveAttribute("dateTime", "2026-03-01T14:05:00.000Z");
    expect(within(article()).queryByRole("region", { name: "今回の更新で加わったこと" })).not.toBeInTheDocument();
    const impact = within(article()).getByRole("region", { name: "読み手への影響" });
    expect(notes.compareDocumentPosition(impact) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lists with its time what an earlier update added when the last one added nothing", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Flaw" });
    rewrite(server, id, [["2026-03-01T13:00:00.000Z", "修正版が公開されました。"]], "2026-03-01T14:00:00.000Z");
    renderApp({ server, route: `/all/${id}` });

    const notes = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "前回読んでから加わったこと" });
    const items = within(notes).getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("2026年3月1日 13:00");
    expect(items[0]).toHaveTextContent("修正版が公開されました。");
  });

  it("shows nothing of an update note on an article without one", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Flaw" });
    server.db.prepare("UPDATE articles SET revision = 1 WHERE id = ?").run(id);
    renderApp({ server, route: `/all/${id}` });

    await within(await screen.findByRole("article", { name: "記事" })).findByRole("heading", { name: "Flaw" });
    expect(within(article()).queryByRole("region", { name: "今回の更新で加わったこと" })).not.toBeInTheDocument();
  });

  it("marks the sources added since the reader last read the article", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Flaw", refs: ["https://example.org/a", "https://example.org/b"] });
    server.db.prepare("UPDATE articles SET revision = 1, read_before_update_at = '2026-03-01T00:00:00.000Z' WHERE id = ?").run(id);
    server.db.prepare("UPDATE article_refs SET added_at = CASE url WHEN 'https://example.org/b' THEN '2026-03-02T00:00:00.000Z' ELSE '2026-02-28T00:00:00.000Z' END").run();
    renderApp({ server, route: `/all/${id}` });

    const sources = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "出典" });
    const items = within(sources).getAllByRole("listitem");
    expect(items[0]).not.toHaveTextContent("新しい出典");
    expect(items[1]).toHaveTextContent("新しい出典");
  });

  it("links each topic the article matched to the editor of that topic", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const flaws = createTopic(server.db, category.id, { text: "exploited flaws in widely used software, but not proof-of-concept code" }, server.clock);
    const ransom = createTopic(server.db, category.id, { text: "ransomware" }, server.clock);
    const id = insertArticle(server.db, {
      categoryId: category.id,
      kind: "news",
      title: "Matched story",
      summary: "s",
      body: "b",
      impact: null,
      importance: 3,
      unconfirmed: false,
      snippetOnly: false,
      event: null,
      now: server.clock().toISOString(),
      previousArticleId: null,
      refs: [],
      topicIds: [flaws.id, ransom.id],
    });
    const { user, path } = renderApp({ server, route: `/all/${id}` });

    const topics = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "トピック" });
    const links = within(topics).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      `/settings/categories/${category.id}#topic-${flaws.id}`,
      `/settings/categories/${category.id}#topic-${ransom.id}`,
    ]);
    // The text is cut to two lines on the screen, but the whole of it is the name that is read out.
    expect(links[0]).toHaveAccessibleName(flaws.text);
    expect(links[0]).toHaveAttribute("title", flaws.text);
    expect(links[0]).toHaveClass("line-clamp-2");

    await user.click(links[1]!);

    expect(path()).toBe(`/settings/categories/${category.id}`);
    expect(await screen.findByLabelText("トピックの文章")).toHaveValue("ransomware");
  });

  it("puts the topics after the sources and before the controls at the end", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const topic = createTopic(server.db, category.id, { text: "ransomware" }, server.clock);
    const id = insertArticle(server.db, {
      categoryId: category.id,
      kind: "news",
      title: "Matched story",
      summary: "s",
      body: "b",
      impact: null,
      importance: 3,
      unconfirmed: false,
      snippetOnly: false,
      event: null,
      now: server.clock().toISOString(),
      previousArticleId: null,
      refs: [{ url: "https://example.org/a", siteName: "Example", title: "Source a", publishedAt: null }],
      topicIds: [topic.id],
    });
    renderApp({ server, route: `/all/${id}` });

    const pane = await screen.findByRole("article", { name: "記事" });
    const topics = await within(pane).findByRole("region", { name: "トピック" });
    const heading = within(pane).getByRole("heading", { name: "Matched story" });
    const sources = within(pane).getByRole("region", { name: "出典" });
    const controls = within(pane).getByRole("group", { name: "記事の操作" });
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(heading, topics)).toBe(true);
    expect(follows(sources, topics)).toBe(true);
    expect(follows(topics, controls)).toBe(true);
  });

  it("shows no topics on a feed article or on a generated one that matched none", async () => {
    const server = makeServer();
    const category = server.category();
    const generated = server.article(category.id, { title: "No topics" });
    const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: category.id }, server.clock);
    const delivered = seedFeedArticle(server.db, feed.id, { title: "Feed post" });

    const first = renderApp({ server, route: `/all/${generated}` });
    await within(await screen.findByRole("article", { name: "記事" })).findByRole("heading", { name: "No topics" });
    expect(within(screen.getByRole("article", { name: "記事" })).queryByRole("region", { name: "トピック" })).not.toBeInTheDocument();
    first.unmount();

    renderApp({ server, route: `/f/${feed.id}/${delivered}` });
    await within(await screen.findByRole("article", { name: "記事" })).findByRole("heading", { name: "Feed post" });
    expect(within(screen.getByRole("article", { name: "記事" })).queryByRole("region", { name: "トピック" })).not.toBeInTheDocument();
    // Nor, on a feed article, the sources with the reasons they were chosen: no judgement chose them.
    expect(within(screen.getByRole("article", { name: "記事" })).queryByRole("region", { name: "出典" })).not.toBeInTheDocument();
  });

  it("says under each source why it was chosen, and nothing under a source without a reason", async () => {
    const server = makeServer();
    const ref = (path: string, extra: { reason?: string | null; importance?: number | null }) => ({
      url: `https://example.org/${path}`,
      siteName: "Example",
      title: `Source ${path}`,
      publishedAt: null,
      ...extra,
    });
    const id = insertArticle(server.db, {
      categoryId: server.category().id,
      kind: "news",
      title: "Chosen story",
      summary: "s",
      body: "b",
      impact: null,
      importance: 4,
      unconfirmed: false,
      snippetOnly: false,
      event: null,
      now: server.clock().toISOString(),
      previousArticleId: null,
      refs: [
        ref("judged", { reason: "A new flaw in a widely used library", importance: 4 }),
        ref("plain", {}),
        ref("markup", { reason: "Uses <b>bold</b> words", importance: null }),
        ref("rated", { importance: 2 }),
      ],
      topicIds: [],
    });
    renderApp({ server, route: `/all/${id}` });

    const sources = await within(await screen.findByRole("article", { name: "記事" })).findByRole("region", { name: "出典" });
    const items = within(sources).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("重要度 4・A new flaw in a widely used library");
    expect(items[1]!.querySelector("p")).toBeNull();
    expect(items[1]).not.toHaveTextContent("重要度");
    // A model wrote the reason: it is shown as plain words, never as markup.
    expect(items[2]).toHaveTextContent("Uses <b>bold</b> words");
    expect(items[2]).not.toHaveTextContent("重要度");
    expect(items[2]!.querySelector("b")).toBeNull();
    expect(items[3]!.querySelector("p")).toHaveTextContent(/^重要度 2$/);
  });

  it("says so when an article was written from snippets only", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Thin", snippetOnly: true });
    renderApp({ server, route: `/all/${id}` });

    expect(await screen.findByText(/出典のページを読めなかったため、抜粋から書いています/)).toBeInTheDocument();
  });

  it("says that an article no longer exists", async () => {
    const server = makeServer();
    server.category();
    renderApp({ server, route: "/all/4242" });
    expect(await screen.findByText("この記事はありません。保存期間を過ぎて削除された可能性があります。")).toBeInTheDocument();
  });
});

describe("read state", () => {
  it("marks an article as read when it is opened and lowers the unread count", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const [first] = articles(server, category.id, [{ title: "First" }, { title: "Second" }]);
    const { user } = renderApp({ server });
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("2"));

    await user.click(await screen.findByRole("link", { name: /First/ }));

    await waitFor(() => expect(getArticle(server.db, first!).isRead).toBe(true));
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("1"));
  });

  it("lowers the counts itself for each article read, and asks the server for them once the reading pauses", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    const server = makeServer();
    const category = server.category("Security");
    const ids = articles(server, category.id, [{ title: "First" }, { title: "Second" }, { title: "Third" }]);
    const { user, requests } = renderApp({ server, advanceTimers: (ms) => void vi.advanceTimersByTime(ms) });
    const counted = () => requests.filter((request) => request === "GET /api/v1/counts").length;
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("3"));
    const before = counted();

    await user.click(await screen.findByRole("link", { name: /First/ }));
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("2"));
    await user.click(screen.getByRole("link", { name: /Second/ }));
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("1"));
    expect(within(nav()).getByRole("link", { name: /Security/ })).toHaveTextContent("1");
    await waitFor(() => expect(getArticle(server.db, ids[1]!).isRead).toBe(true));
    expect(counted()).toBe(before);

    await vi.advanceTimersByTimeAsync(3500);
    await waitFor(() => expect(counted()).toBe(before + 1));
    expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("1");
  });

  it("puts the counts back when the server could not store the read state", async () => {
    const server = makeServer();
    const category = server.category("Security");
    articles(server, category.id, [{ title: "First" }, { title: "Second" }]);
    const { user } = renderApp({ server });
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("2"));
    const original = server.app.request.bind(server.app);
    server.app.request = ((input: string, init?: RequestInit) =>
      init?.method === "PATCH" ? Promise.reject(new TypeError("fetch failed")) : original(input, init)) as typeof server.app.request;

    await user.click(await screen.findByRole("link", { name: /First/ }));

    expect(await screen.findByText(/既読にできませんでした/)).toBeInTheDocument();
    expect(row(/First/)).toHaveAttribute("data-read", "false");
    expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("2");
  });

  it("keeps an article that was just read in the unread list until the user moves on", async () => {
    const server = makeServer();
    const category = server.category();
    articles(server, category.id, [{ title: "First" }, { title: "Second" }]);
    const { user } = renderApp({ server });

    await user.click(await screen.findByRole("link", { name: /First/ }));
    await screen.findByRole("heading", { level: 2, name: "First" });
    await user.click(screen.getByRole("link", { name: /Second/ }));
    await screen.findByRole("heading", { level: 2, name: "Second" });

    expect(rowTitles()).toEqual(["Second", "First"]);
    await waitFor(() => expect(row(/First/)).toHaveAttribute("data-read", "true"));
    await user.click(screen.getByRole("link", { name: /First/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "First" })).toBeInTheDocument();
  });

  it("shows a follow-up to an article read in the unread list with its new title and unread once the list is fetched again", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    const { user } = renderApp({ server });
    await user.click(await screen.findByRole("link", { name: /Story/ }));
    await screen.findByRole("heading", { level: 2, name: "Story" });
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "true"));

    server.clock.advance(MINUTE);
    reviseArticle(server.db, id, {
      title: "Story, patched",
      summary: "Now patched.",
      body: "Second version.",
      impact: null,
      importance: 3,
      unconfirmed: false,
      snippetOnly: false,
      event: null,
      now: server.clock().toISOString(),
      refs: [],
      topicIds: [],
    });
    // A star fetches the lists again.
    await user.keyboard("s");

    await waitFor(() => expect(rowTitles()).toEqual(["Story, patched"]));
    expect(row(/Story, patched/)).toHaveAttribute("data-read", "false");
  });

  it("keeps an unread article opened directly in the unread list, when it was read before the list arrived", async () => {
    const server = makeServer();
    const category = server.category();
    const [oldest, middle, newest] = articles(server, category.id, [{ title: "Oldest" }, { title: "Middle" }, { title: "Newest" }]);
    const held = gate();
    const { user, path } = renderApp({
      server,
      route: `/unread/${middle}`,
      hold: (request) => (request.startsWith("GET /api/v1/articles?") ? held.wait : undefined),
    });
    await screen.findByRole("heading", { level: 2, name: "Middle" });
    await waitFor(() => expect(getArticle(server.db, middle!).isRead).toBe(true));

    await act(async () => held.open());

    await waitFor(() => expect(rowTitles()).toEqual(["Newest", "Middle", "Oldest"]));
    expect(row(/Middle/)).toHaveAttribute("data-read", "true");
    await user.keyboard("j");
    expect(await screen.findByRole("heading", { level: 2, name: "Oldest" })).toBeInTheDocument();
    expect(path()).toBe(`/unread/${oldest}`);
    await user.keyboard("k");
    expect(await screen.findByRole("heading", { level: 2, name: "Middle" })).toBeInTheDocument();
    await user.keyboard("k");
    expect(await screen.findByRole("heading", { level: 2, name: "Newest" })).toBeInTheDocument();
    expect(path()).toBe(`/unread/${newest}`);
  });

  it("keeps an unread article older than the first page in its place when it is opened directly", async () => {
    const server = makeServer();
    const ids = articles(
      server,
      server.category().id,
      Array.from({ length: 51 }, (_, index) => ({ title: `Story ${index + 1}` })),
    );
    renderApp({ server, route: `/unread/${ids[0]}` });
    await screen.findByRole("heading", { level: 2, name: "Story 1" });
    await waitFor(() => expect(getArticle(server.db, ids[0]!).isRead).toBe(true));

    await waitFor(() => expect(rowTitles()).toHaveLength(51));
    expect(rowTitles().at(-1)).toBe("Story 1");
    expect(row(/Story 1(?!\d)/)).toHaveAttribute("data-read", "true");
  });

  it("drops the articles that were read once the list is refreshed", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "First" }, { title: "Second" }]);
    const { user } = renderApp({ server });

    await user.click(await screen.findByRole("link", { name: /First/ }));
    await waitFor(() => expect(row(/First/)).toHaveAttribute("data-read", "true"));
    await user.click(screen.getByRole("button", { name: "読み直す" }));

    await waitFor(() => expect(rowTitles()).toEqual(["Second"]));
  });

  describe("reading the list again", () => {
    const toast = () => screen.queryByText(/新しい記事/, { selector: '[role="status"] > span' });

    /** Holds the lists of articles the client asks for until `release` is called. */
    function holdLists(server: TestServer) {
      const original = server.app.request.bind(server.app);
      let gate: Promise<void> | null = null;
      let open = () => {};
      server.app.request = (async (input: string, init?: RequestInit) => {
        if ((init?.method ?? "GET") === "GET" && /\/articles(\?|$)/.test(String(input)) && gate) await gate;
        return original(input, init);
      }) as typeof server.app.request;
      onTestFinished(() => {
        server.app.request = original;
      });
      return {
        hold: () => {
          gate = new Promise((resolve) => {
            open = resolve;
          });
        },
        release: () => {
          gate = null;
          open();
        },
      };
    }

    it("shows that it is reading while it reads, and takes neither the button nor r meanwhile", async () => {
      const server = makeServer();
      articles(server, server.category().id, [{ title: "First" }]);
      const lists = holdLists(server);
      const { user, requests } = renderApp({ server });
      await screen.findByRole("link", { name: /First/ });

      lists.hold();
      await user.click(screen.getByRole("button", { name: "読み直す" }));

      const busy = await screen.findByRole("button", { name: "読み直し中…" });
      expect(busy).toBeDisabled();
      const asked = requests.filter((request) => /^GET \S*\/articles\?/.test(request)).length;
      await user.keyboard("r");
      expect(requests.filter((request) => /^GET \S*\/articles\?/.test(request)).length).toBe(asked);
      expect(toast()).toBeNull();

      lists.release();
      expect(await screen.findByRole("button", { name: "読み直す" })).toBeEnabled();
      expect(await screen.findByText("新しい記事はありませんでした", { selector: '[role="status"] > span' })).toBeInTheDocument();
    });

    it("says how many articles came into the list", async () => {
      const server = makeServer();
      const category = server.category();
      articles(server, category.id, [{ title: "First" }]);
      const { user } = renderApp({ server });
      await screen.findByRole("link", { name: /First/ });
      articles(server, category.id, [{ title: "Second" }, { title: "Third" }]);

      await user.click(screen.getByRole("button", { name: "読み直す" }));

      expect(await screen.findByText("新しい記事が2件あります", { selector: '[role="status"] > span' })).toBeInTheDocument();
      expect(rowTitles()).toEqual(["Third", "Second", "First"]);
    });

    it("says that nothing new came in when r is pressed and rows read went away", async () => {
      const server = makeServer();
      articles(server, server.category().id, [{ title: "First" }, { title: "Second" }]);
      const { user } = renderApp({ server });
      await user.click(await screen.findByRole("link", { name: /First/ }));
      await waitFor(() => expect(row(/First/)).toHaveAttribute("data-read", "true"));

      await user.keyboard("r");

      expect(await screen.findByText("新しい記事はありませんでした", { selector: '[role="status"] > span' })).toBeInTheDocument();
      expect(rowTitles()).toEqual(["Second"]);
    });

    it("says nothing in a toast when the list cannot be read", async () => {
      const server = makeServer();
      articles(server, server.category().id, [{ title: "First" }]);
      let offline = false;
      const { user } = renderApp({ server, offline: () => offline });
      await screen.findByRole("link", { name: /First/ });

      offline = true;
      await user.click(screen.getByRole("button", { name: "読み直す" }));

      await waitFor(() => expect(screen.getByRole("button", { name: "読み直す" })).toBeEnabled());
      expect(toast()).toBeNull();
    });

    it("says nothing about new articles after marking everything as read", async () => {
      const server = makeServer();
      articles(server, server.category().id, [{ title: "One" }, { title: "Two" }]);
      const { user } = renderApp({ server });
      await screen.findByRole("link", { name: /Two/ });

      await user.click(screen.getByRole("button", { name: "すべて既読にする" }));

      expect(await screen.findByText("2件を既読にしました", { selector: '[role="status"] > span' })).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("link", { name: /Two/ })).not.toBeInTheDocument());
      expect(toast()).toBeNull();
    });
  });

  describe("rows that a refetch brings", () => {
    /** The button that stands for 読み直す while rows are held. */
    const notice = (count: number) => screen.queryByRole("button", { name: `新着${count}件` });

    /** An unread list newest first, open at its top, and an article made after it was shown. */
    async function arrived(route = "/unread") {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      onTestFinished(() => void vi.useRealTimers());
      const server = makeServer();
      const category = server.category("Tools");
      const ids = articles(server, category.id, [{ title: "First" }, { title: "Second" }]);
      const view = renderApp({ server, route });
      await waitFor(() => expect(rowTitles()).toEqual(["Second", "First"]));
      const late = server.article(category.id, { title: "Arrived later" });
      server.clock.advance(MINUTE);
      return { ...view, server, category, ids, late };
    }

    it("keeps the rows where they are, and says in the header how many arrived, while the unread count grows", async () => {
      const { user } = await arrived();
      await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("2"));

      await vi.advanceTimersByTimeAsync(61_000);

      await waitFor(() => expect(notice(1)).toBeInTheDocument());
      expect(notice(1)).toHaveAttribute("title", expect.stringContaining("新しい記事が1件あります"));
      expect(rowTitles()).toEqual(["Second", "First"]);
      expect(screen.queryByRole("button", { name: "読み直す" })).not.toBeInTheDocument();
      await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("3"));

      await user.click(notice(1)!);

      await waitFor(() => expect(rowTitles()).toEqual(["Arrived later", "Second", "First"]));
      expect(screen.getByRole("button", { name: "読み直す" })).toBeInTheDocument();
      expect(notice(1)).toBeNull();
    });

    it("lets the held rows in with r", async () => {
      const { user } = await arrived();
      await vi.advanceTimersByTimeAsync(61_000);
      await waitFor(() => expect(notice(1)).toBeInTheDocument());

      await user.keyboard("r");

      await waitFor(() => expect(rowTitles()).toEqual(["Arrived later", "Second", "First"]));
    });

    it("lets the held rows in when the list is chosen again", async () => {
      const { user } = await arrived();
      await vi.advanceTimersByTimeAsync(61_000);
      await waitFor(() => expect(notice(1)).toBeInTheDocument());

      await user.click(within(nav()).getByRole("link", { name: /^Tools/ }));
      await screen.findByRole("heading", { level: 1, name: "Tools" });
      await waitFor(() => expect(rowTitles()).toEqual(["Arrived later", "Second", "First"]));
      await user.click(within(nav()).getByRole("link", { name: /^未読/ }));
      await screen.findByRole("heading", { level: 1, name: "未読" });

      await waitFor(() => expect(rowTitles()).toEqual(["Arrived later", "Second", "First"]));
      expect(notice(1)).toBeNull();
    });

    it("holds the rows that arrive in a list shown empty", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      onTestFinished(() => void vi.useRealTimers());
      const server = makeServer();
      const category = server.category();
      renderApp({ server });
      await screen.findByText("未読の記事はありません。");
      server.article(category.id, { title: "Arrived later" });

      await vi.advanceTimersByTimeAsync(61_000);

      await waitFor(() => expect(notice(1)).toBeInTheDocument());
      expect(screen.queryByRole("link", { name: /Arrived later/ })).not.toBeInTheDocument();
    });

    it("leaves the held rows unread when everything shown is marked read", async () => {
      const { user, server, ids, late } = await arrived();
      await vi.advanceTimersByTimeAsync(61_000);
      await waitFor(() => expect(notice(1)).toBeInTheDocument());

      await user.click(screen.getByRole("button", { name: "すべて既読にする" }));

      await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([true, true]));
      expect(getArticle(server.db, late).isRead).toBe(false);
      await waitFor(() => expect(rowTitles()).toEqual(["Arrived later"]));
    });

    it("adds what the next page brings below the rows shown at once", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      onTestFinished(() => void vi.useRealTimers());
      const server = makeServer();
      articles(
        server,
        server.category().id,
        Array.from({ length: 51 }, (_, index) => ({ title: `Story ${index + 1}` })),
      );
      renderApp({ server });
      await screen.findByRole("link", { name: /Story 51/ });
      expect(rowTitles()).toHaveLength(50);

      act(() => intersect(moreMark()!));

      await waitFor(() => expect(rowTitles()).toHaveLength(51));
      expect(rowTitles().at(-1)).toBe("Story 1");
      expect(notice(1)).toBeNull();
    });
  });

  it("puts an article back to unread on request", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Later" });
    const { user } = renderApp({ server, route: `/unread/${id}` });
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));

    await user.click(await (await actions()).findByRole("button", { name: "未読に戻す" }));

    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(false));
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("1"));
    expect((await actions()).getByRole("button", { name: "既読にする" })).toBeInTheDocument();
  });

  it("marks everything in the list as read, but not an article that arrived after the list was loaded", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const listed = articles(server, category.id, [{ title: "Listed A" }, { title: "Listed B" }]);
    const { user } = renderApp({ server, route: "/c/security" });
    await screen.findByRole("link", { name: /Listed B/ });
    const late = server.article(category.id, { title: "Arrived late" });

    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));

    await waitFor(() => expect(listed.map((id) => getArticle(server.db, id).isRead)).toEqual([true, true]));
    expect(getArticle(server.db, late).isRead).toBe(false);
    expect(await screen.findByRole("status")).toHaveTextContent("2件を既読にしました");
  });

  it("marks only what the importance filter shows", async () => {
    const server = makeServer();
    const category = server.category();
    const [low, high] = articles(server, category.id, [{ title: "Low", importance: 3 }, { title: "High", importance: 4 }]);
    const { user } = renderApp({ server, route: "/unread?min=4" });
    await screen.findByRole("link", { name: /High/ });

    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));

    await waitFor(() => expect(getArticle(server.db, high!).isRead).toBe(true));
    expect(getArticle(server.db, low!).isRead).toBe(false);
  });

  it("undoes marking everything as read", async () => {
    const server = makeServer();
    const ids = articles(server, server.category().id, [{ title: "One" }, { title: "Two" }]);
    const { user } = renderApp({ server });
    await screen.findByRole("link", { name: /Two/ });
    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));
    await waitFor(() => expect(getArticle(server.db, ids[0]!).isRead).toBe(true));

    await user.click(within(await screen.findByRole("status")).getByRole("button", { name: "取り消す" }));

    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([false, false]));
    await waitFor(() => expect(rowTitles()).toEqual(["Two", "One"]));
  });

  it("says when the undo failed, and sends the same articles again on request", async () => {
    const server = makeServer();
    const ids = articles(server, server.category().id, [{ title: "One" }, { title: "Two" }]);
    let offline = false;
    const { user } = renderApp({ server, offline: () => offline });
    await screen.findByRole("link", { name: /Two/ });
    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));
    await waitFor(() => expect(getArticle(server.db, ids[0]!).isRead).toBe(true));

    offline = true;
    await user.click(within(await screen.findByRole("status")).getByRole("button", { name: "取り消す" }));
    const failed = await screen.findByText("既読を取り消せませんでした");
    expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([true, true]);

    offline = false;
    await user.click(within(failed.closest("[role=status]")!).getByRole("button", { name: "もう一度試す" }));
    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([false, false]));
  });

  it("marks once while the answer waits, by the button or Shift+A, and keeps the undo of that marking", async () => {
    const server = makeServer();
    const ids = articles(server, server.category().id, [{ title: "One" }, { title: "Two" }]);
    const { user, requests, hold } = renderApp({ server });
    await screen.findByRole("link", { name: /Two/ });
    const held = hold("POST /api/v1/articles/mark-read");

    const button = screen.getByRole("button", { name: "すべて既読にする" });
    await user.click(button);
    await user.click(button);
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Shift>}A{/Shift}");

    expect(button).toBeDisabled();
    expect(requests.filter((request) => request === "POST /api/v1/articles/mark-read")).toHaveLength(1);
    await held.release();
    const status = await screen.findByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("2件を既読にしました"));
    expect(within(status).getByRole("button", { name: "取り消す" })).toBeInTheDocument();
    expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([true, true]);
  });

  it("offers no bulk action where it would hide what the user came to see", async () => {
    const server = makeServer();
    setArticleFlags(server.db, server.article(server.category().id, { title: "Kept" }), { starred: true }, server.clock().toISOString());
    renderApp({ server, route: "/starred" });
    await screen.findByRole("link", { name: /Kept/ });
    expect(screen.queryByRole("button", { name: "すべて既読にする" })).not.toBeInTheDocument();
  });
});

describe("stars", () => {
  it("adds a star, shows it in the list and the article, and lists the article under starred", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Keep me" });
    const { user } = renderApp({ server, route: `/all/${id}` });

    await user.click(await (await actions()).findByRole("button", { name: "スターを付ける" }));

    expect(await (await actions()).findByRole("button", { name: "スターを外す" })).toBeInTheDocument();
    // The star is drawn as an icon, named for screen readers, in the row and above the article.
    await waitFor(() => expect(within(row(/Keep me/)).getByRole("img", { name: "スター" })).toBeInTheDocument());
    expect(row(/Keep me/)).not.toHaveTextContent("スター");
    expect(within(screen.getByRole("article")).getByRole("img", { name: "スター" })).toBeInTheDocument();
    await waitFor(() => expect(getArticle(server.db, id).starred).toBe(true));
    await user.click(within(nav()).getByRole("link", { name: /^スター/ }));
    await waitFor(() => expect(rowTitles()).toEqual(["Keep me"]));
  });

  it("switches the star and the read state from the line above the headline", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "On top" });
    const { user } = renderApp({ server, route: `/all/${id}` });
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    const top = await topActions();
    const heading = within(article()).getByRole("heading", { name: "On top" });
    expect(Boolean(top.getByRole("button", { name: "スターを付ける" }).compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(top.getByRole("button", { name: "スターを付ける" })).toHaveAttribute("aria-pressed", "false");

    await user.click(top.getByRole("button", { name: "スターを付ける" }));

    await waitFor(() => expect(getArticle(server.db, id).starred).toBe(true));
    expect(await top.findByRole("button", { name: "スターを外す" })).toHaveAttribute("aria-pressed", "true");
    // The controls at the end say the same.
    expect((await actions()).getByRole("button", { name: "スターを外す" })).toBeInTheDocument();

    await user.click(top.getByRole("button", { name: "未読に戻す" }));

    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(false));
    expect(await top.findByRole("button", { name: "既読にする" })).toBeInTheDocument();
    await user.click(top.getByRole("button", { name: "既読にする" }));
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
  });

  /** Three starred articles, listed newest first as Star 3, Star 2, Star 1. */
  function starredThree() {
    const server = makeServer();
    const ids = articles(server, server.category().id, [{ title: "Star 1" }, { title: "Star 2" }, { title: "Star 3" }]);
    for (const id of ids) setArticleFlags(server.db, id!, { starred: true }, server.clock().toISOString());
    return { server, ids };
  }
  const starIcon = (title: RegExp) => within(row(title)).queryByRole("img", { name: "スター" });

  /** Opens Star 2 in the starred list and takes its star away with s. */
  async function unstarSecond(server: TestServer, id: number) {
    const rendered = renderApp({ server, route: "/starred" });
    await rendered.user.click(await within(list()).findByRole("link", { name: /Star 2/ }));
    await screen.findByRole("heading", { level: 2, name: "Star 2" });
    await rendered.user.keyboard("s");
    await waitFor(() => expect(getArticle(server.db, id).starred).toBe(false));
    return rendered;
  }

  it("keeps a row unstarred in the starred list, without the star, and moves on from it with j", async () => {
    const { server, ids } = starredThree();
    const { user } = await unstarSecond(server, ids[1]!);

    await waitFor(() => expect(starIcon(/Star 2/)).not.toBeInTheDocument());
    expect(rowTitles()).toEqual(["Star 3", "Star 2", "Star 1"]);
    expect(within(list()).getByRole("link", { name: /Star 2/ })).toHaveAttribute("aria-current", "true");

    await user.keyboard("j");

    expect(await screen.findByRole("heading", { level: 2, name: "Star 1" })).toBeInTheDocument();
  });

  it("drops the unstarred row once the starred list is refreshed", async () => {
    const { server, ids } = starredThree();
    const { user } = await unstarSecond(server, ids[1]!);
    await waitFor(() => expect(starIcon(/Star 2/)).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "読み直す" }));

    await waitFor(() => expect(rowTitles()).toEqual(["Star 3", "Star 1"]));
  });

  it("drops the unstarred row once another list is chosen and the starred list opened again", async () => {
    const { server, ids } = starredThree();
    const { user } = await unstarSecond(server, ids[1]!);
    await waitFor(() => expect(starIcon(/Star 2/)).not.toBeInTheDocument());

    await user.click(within(nav()).getByRole("link", { name: "最近読んだ記事" }));
    await screen.findByRole("heading", { level: 1, name: "最近読んだ記事" });
    await user.click(within(nav()).getByRole("link", { name: /^スター/ }));

    await waitFor(() => expect(rowTitles()).toEqual(["Star 3", "Star 1"]));
  });

  it("stars the kept row again with s, and shows it once", async () => {
    const { server, ids } = starredThree();
    const { user } = await unstarSecond(server, ids[1]!);
    await waitFor(() => expect(starIcon(/Star 2/)).not.toBeInTheDocument());

    await user.keyboard("s");

    await waitFor(() => expect(getArticle(server.db, ids[1]!).starred).toBe(true));
    await waitFor(() => expect(starIcon(/Star 2/)).toBeInTheDocument());
    expect(rowTitles()).toEqual(["Star 3", "Star 2", "Star 1"]);
  });
});

describe("misses", () => {
  const missed = (server: TestServer, id: number) => getArticle(server.db, id).missed;

  it("marks a generated article as a miss with the button, says so, and shows the button pressed", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Off topic" });
    const { user } = renderApp({ server, route: `/unread/${id}` });
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));

    await user.click(await screen.findByRole("button", { name: "外れの印を付ける" }));

    await waitFor(() => expect(missed(server, id)).toBe(true));
    expect(await screen.findByRole("button", { name: "外れの印を外す" })).toHaveAttribute("aria-pressed", "true");
    const status = await screen.findByText("外れの印を付けました", { selector: '[role="status"] > span' });
    expect(within(status.closest<HTMLElement>('[role="status"]')!).getByRole("button", { name: "取り消す" })).toBeInTheDocument();
    expect(getArticle(server.db, id).isRead).toBe(true);
  });

  it("marks an unread article as a miss and read with x, and puts both back with the undo", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Off topic" });
    const { user } = renderApp({ server, route: "/unread" });
    await user.click(await screen.findByRole("link", { name: /Off topic/ }));
    await screen.findByRole("heading", { level: 2, name: "Off topic" });
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    await user.keyboard("m");
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(false));

    await user.keyboard("x");

    const status = (await screen.findByText("外れの印を付けて、既読にしました", { selector: '[role="status"] > span' })).closest<HTMLElement>(
      '[role="status"]',
    )!;
    await waitFor(() => expect(getArticle(server.db, id)).toMatchObject({ missed: true, isRead: true }));
    await waitFor(() => expect(row(/Off topic/)).toHaveAttribute("data-read", "true"));

    await user.click(within(status).getByRole("button", { name: "取り消す" }));

    await waitFor(() => expect(getArticle(server.db, id)).toMatchObject({ missed: false, isRead: false }));
    await waitFor(() => expect(row(/Off topic/)).toHaveAttribute("data-read", "false"));
    expect(screen.getByRole("button", { name: "外れの印を付ける" })).toHaveAttribute("aria-pressed", "false");
  });

  it("leads from the toast to the editor of the article's topic", async () => {
    const server = makeServer();
    const category = server.category();
    const topic = createTopic(server.db, category.id, { text: "ransomware" }, server.clock);
    const id = server.article(category.id, { title: "Off topic", topicIds: [topic.id] });
    const { user, path } = renderApp({ server, route: `/all/${id}` });

    await user.click(await screen.findByRole("button", { name: "外れの印を付ける" }));
    const status = (await screen.findByText(/^外れの印を付け/, { selector: '[role="status"] > span' })).closest<HTMLElement>('[role="status"]')!;
    expect(within(status).getByRole("button", { name: "取り消す" })).toBeInTheDocument();
    await user.click(within(status).getByRole("button", { name: "トピックを見直す" }));

    await waitFor(() => expect(path()).toBe(`/settings/categories/${category.id}`));
    expect(await screen.findByLabelText("トピックの文章")).toHaveValue("ransomware");
    expect(missed(server, id)).toBe(true);
  });

  it("offers no way to a topic for an article whose topics are gone", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Off topic", topicIds: [] });
    const { user } = renderApp({ server, route: `/all/${id}` });

    await user.click(await screen.findByRole("button", { name: "外れの印を付ける" }));

    const status = (await screen.findByText(/^外れの印を付け/, { selector: '[role="status"] > span' })).closest<HTMLElement>('[role="status"]')!;
    expect(within(status).queryByRole("button", { name: "トピックを見直す" })).not.toBeInTheDocument();
  });

  it("takes only the mark away when pressed again, and leaves the article read", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Off topic" });
    setArticleFlags(server.db, id, { missed: true }, server.clock().toISOString());
    const { user } = renderApp({ server, route: `/all/${id}` });

    await user.click(await screen.findByRole("button", { name: "外れの印を外す" }));

    await waitFor(() => expect(getArticle(server.db, id)).toMatchObject({ missed: false, isRead: true }));
    expect(await screen.findByRole("button", { name: "外れの印を付ける" })).toBeInTheDocument();
  });

  it("offers no miss on a feed article, and x does nothing there", async () => {
    const server = makeServer();
    const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: null }, server.clock);
    const post = seedFeedArticle(server.db, feed.id, { title: "A post" });
    const { user, requests } = renderApp({ server, route: `/all/${post}` });
    await screen.findByRole("heading", { level: 2, name: "A post" });
    await waitFor(() => expect(getArticle(server.db, post).isRead).toBe(true));

    await user.keyboard("x");

    expect(screen.queryByRole("button", { name: "外れの印を付ける" })).not.toBeInTheDocument();
    expect(requests.filter((request) => request.startsWith("PATCH"))).toHaveLength(1);
    expect(missed(server, post)).toBe(false);
  });
});

describe("the link of an article", () => {
  /** The toast with the message: the article shows notes of its own as statuses. */
  const toastSays = (text: string) => screen.findByText(text, { selector: '[role="status"] > span' });

  it("copies the title of a generated article and its main source as a Markdown link with the button", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Two sources", refs: ["https://example.org/first", "https://example.org/second"] });
    const { user } = renderApp({ server, route: `/all/${id}` });

    const button = await screen.findByRole("button", { name: "リンクをコピー" });
    expect(button).toHaveAttribute("aria-keyshortcuts", "c");
    await user.click(button);

    await toastSays("リンクをコピーしました");
    expect(await navigator.clipboard.readText()).toBe("[Two sources](https://example.org/first)");
  });

  it("copies the link of the article in the article pane with c", async () => {
    const server = makeServer();
    server.article(server.category().id, { title: "By key", refs: ["https://example.org/key"] });
    const { user } = renderApp({ server, route: "/all" });
    await user.click(await screen.findByRole("link", { name: /By key/ }));
    await screen.findByRole("heading", { level: 2, name: "By key" });

    await user.keyboard("c");

    await toastSays("リンクをコピーしました");
    expect(await navigator.clipboard.readText()).toBe("[By key](https://example.org/key)");
  });

  it("offers nothing to copy for a generated article without a source, and c does nothing there", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "No source", refs: [] });
    const { user } = renderApp({ server, route: `/all/${id}` });
    await screen.findByRole("heading", { level: 2, name: "No source" });
    await navigator.clipboard.writeText("before");

    await user.keyboard("c");

    expect(screen.queryByRole("button", { name: "リンクをコピー" })).not.toBeInTheDocument();
    expect((await actions()).getByRole("button", { name: "スターを付ける" })).toBeInTheDocument();
    expect(screen.queryByText("リンクをコピーしました")).not.toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe("before");
  });

  it("says so when the browser copies neither way", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Refused", refs: ["https://example.org/refused"] });
    const { user } = renderApp({ server, route: `/all/${id}` });
    const button = await screen.findByRole("button", { name: "リンクをコピー" });
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } });
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
    onTestFinished(() => {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      delete (document as { execCommand?: unknown }).execCommand;
    });

    await user.click(button);

    await toastSays("リンクをコピーできませんでした");
  });
});

describe("stopping follow-ups", () => {
  it("stops the follow-ups of a generated article with the button and lets them come again, leaving the read state alone", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Long story" });
    const { user } = renderApp({ server, route: "/unread" });
    await user.click(await screen.findByRole("link", { name: /Long story/ }));
    await screen.findByRole("heading", { level: 2, name: "Long story" });
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    await user.keyboard("m");
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(false));

    await user.click(screen.getByRole("button", { name: "この話題の続報を止める" }));

    await waitFor(() => expect(getArticle(server.db, id)).toMatchObject({ followUpsStopped: true, isRead: false, missed: false }));
    expect(await screen.findByRole("button", { name: "続報の停止を解除する" })).toHaveAttribute("aria-pressed", "true");
    expect(row(/Long story/)).toHaveAttribute("data-read", "false");

    await user.click(screen.getByRole("button", { name: "続報の停止を解除する" }));

    await waitFor(() => expect(getArticle(server.db, id)).toMatchObject({ followUpsStopped: false, isRead: false }));
    expect(await screen.findByRole("button", { name: "この話題の続報を止める" })).toHaveAttribute("aria-pressed", "false");
  });

  it("offers no stop on a feed article", async () => {
    const server = makeServer();
    const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: null }, server.clock);
    const post = seedFeedArticle(server.db, feed.id, { title: "A post" });
    renderApp({ server, route: `/all/${post}` });
    await screen.findByRole("heading", { level: 2, name: "A post" });

    expect(screen.queryByRole("button", { name: "この話題の続報を止める" })).not.toBeInTheDocument();
  });
});

describe("a star or a read state the server cannot store", () => {
  /** The toast with the message: the article shows notes of its own as statuses. */
  const toastSays = async (text: string) =>
    (await screen.findByText(text, { selector: '[role="status"] > span' })).closest<HTMLElement>('[role="status"]')!;

  /** Opens the article in the unread list, which reads it, and waits until the server has it read. */
  async function openUnread(server: TestServer, id: number, offline: () => boolean) {
    const rendered = renderApp({ server, route: "/unread", offline });
    await rendered.user.click(await screen.findByRole("link", { name: /Story/ }));
    await screen.findByRole("heading", { level: 2, name: "Story" });
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "true"));
    return rendered;
  }

  it("shows a row kept in the unread list unread again when m fails to read it, and reads it when asked to try again", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    let offline = false;
    const { user } = await openUnread(server, id, () => offline);
    await user.keyboard("m");
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(false));
    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "false"));

    offline = true;
    await user.keyboard("m");

    const status = await toastSays("既読にできませんでした");
    expect(row(/Story/)).toHaveAttribute("data-read", "false");
    expect((await actions()).getByRole("button", { name: "既読にする" })).toBeInTheDocument();
    offline = false;
    await user.click(within(status).getByRole("button", { name: "もう一度試す" }));

    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "true"));
  });

  it("shows the article read again when m fails to put it back to unread", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    let offline = false;
    const { user } = await openUnread(server, id, () => offline);

    offline = true;
    await user.keyboard("m");

    await toastSays("未読に戻せませんでした");
    expect(row(/Story/)).toHaveAttribute("data-read", "true");
    expect((await actions()).getByRole("button", { name: "未読に戻す" })).toBeInTheDocument();
    expect(getArticle(server.db, id).isRead).toBe(true);
  });

  it("takes the star off a row kept in the unread list again when s fails to add it, and adds it when asked to try again", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    let offline = false;
    const { user } = await openUnread(server, id, () => offline);

    offline = true;
    await user.keyboard("s");

    const status = await toastSays("スターを付けられませんでした");
    expect(within(row(/Story/)).queryByRole("img", { name: "スター" })).toBeNull();
    expect((await actions()).getByRole("button", { name: "スターを付ける" })).toBeInTheDocument();
    offline = false;
    await user.click(within(status).getByRole("button", { name: "もう一度試す" }));

    await waitFor(() => expect(getArticle(server.db, id).starred).toBe(true));
    await waitFor(() => expect(within(row(/Story/)).getByRole("img", { name: "スター" })).toBeInTheDocument());
  });

  it("puts the star back when s fails to take it off, and takes it off when asked to try again", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    setArticleFlags(server.db, id, { starred: true }, server.clock().toISOString());
    let offline = false;
    const { user } = await openUnread(server, id, () => offline);
    await waitFor(() => expect(within(row(/Story/)).getByRole("img", { name: "スター" })).toBeInTheDocument());

    offline = true;
    await user.keyboard("s");

    const status = await toastSays("スターを外せませんでした");
    expect(within(row(/Story/)).getByRole("img", { name: "スター" })).toBeInTheDocument();
    expect((await actions()).getByRole("button", { name: "スターを外す" })).toBeInTheDocument();
    offline = false;
    await user.click(within(status).getByRole("button", { name: "もう一度試す" }));

    await waitFor(() => expect(getArticle(server.db, id).starred).toBe(false));
  });

  it("says so, and leaves the row unread, when opening an article fails to read it", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    let failing = true;
    const original = server.app.request.bind(server.app);
    server.app.request = ((input: string, init?: RequestInit) => {
      if (failing && init?.method === "PATCH" && /\/articles\/\d+$/.test(String(input))) return Promise.reject(new TypeError("fetch failed"));
      return original(input, init);
    }) as typeof server.app.request;
    onTestFinished(() => {
      server.app.request = original;
    });
    const { user } = renderApp({ server, route: "/unread" });

    await user.click(await screen.findByRole("link", { name: /Story/ }));

    const status = await toastSays("既読にできませんでした");
    expect(row(/Story/)).toHaveAttribute("data-read", "false");
    expect(getArticle(server.db, id).isRead).toBe(false);
    failing = false;
    await user.click(within(status).getByRole("button", { name: "もう一度試す" }));

    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "true"));
  });

  it("says so when undoing everything marked read fails, and undoes it when asked to try again", async () => {
    const server = makeServer();
    const ids = articles(server, server.category().id, [{ title: "One" }, { title: "Two" }]);
    let offline = false;
    const { user } = renderApp({ server, offline: () => offline });
    await screen.findByRole("link", { name: /Two/ });
    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));
    const done = await toastSays("2件を既読にしました");

    offline = true;
    await user.click(within(done).getByRole("button", { name: "取り消す" }));

    const status = await toastSays("既読を取り消せませんでした");
    expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([true, true]);
    offline = false;
    await user.click(within(status).getByRole("button", { name: "もう一度試す" }));

    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([false, false]));
    await waitFor(() => expect(rowTitles()).toEqual(["Two", "One"]));
  });
});

describe("a star or a read state changed while the list or the change before is still under way", () => {
  const listFetch = (request: string) => /^GET \S*\/articles\?/.test(request);
  const patchOf = (id: number) => (request: string) => new RegExp(`^PATCH \\S*/articles/${id}$`).test(request);
  const patches = (requests: string[]) => requests.filter((request) => request.startsWith("PATCH"));

  /** Opens the article in the full list, which reads it, and waits until the server has it read. */
  async function openInAll(server: TestServer, id: number) {
    const rendered = renderApp({ server, route: "/all" });
    await rendered.user.click(await screen.findByRole("link", { name: /Story/ }));
    await screen.findByRole("heading", { level: 2, name: "Story" });
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "true"));
    return rendered;
  }

  it("shows an article opened with the list read, when the first load of the list answers after it was read", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    const { hold, requests } = renderApp({ server, route: `/all/${id}` });
    // The list waits for the list views, so it is not asked for yet.
    expect(requests.some(listFetch)).toBe(false);
    const late = hold(listFetch);
    await screen.findByRole("heading", { level: 2, name: "Story" });
    await waitFor(() => expect(late.held()).toBe(1));
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));

    await late.release();

    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "true"));
  });

  it("keeps an article read in the unread list when its first load answers after it was read", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    const { hold } = renderApp({ server, route: `/unread/${id}` });
    const late = hold(listFetch);
    await screen.findByRole("heading", { level: 2, name: "Story" });
    await waitFor(() => expect(late.held()).toBe(1));
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));

    await late.release();

    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "true"));
  });

  it("shows the next page, and m's state, when m is pressed while the next page loads", async () => {
    const server = makeServer();
    const category = server.category();
    const ids = articles(server, category.id, [{ title: "Last of all" }, ...Array.from({ length: 50 }, (_, index) => ({ title: `Filler ${index}` })), { title: "Story" }]);
    const id = ids.at(-1)!;
    const { user, hold } = await openInAll(server, id);
    const late = hold(listFetch);
    act(() => intersect(moreMark()!, true, { stays: false }));
    await waitFor(() => expect(late.held()).toBe(1));

    await user.keyboard("m");
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(false));
    await late.release();

    expect(await within(list()).findByRole("link", { name: /Last of all/ })).toBeInTheDocument();
    expect(row(/Story/)).toHaveAttribute("data-read", "false");
  });

  it("keeps m's state when the list fetched again after s answers late", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    const { user, hold } = await openInAll(server, id);
    const late = hold(listFetch);
    await user.keyboard("s");
    await waitFor(() => expect(late.held()).toBeGreaterThan(0));

    await user.keyboard("m");
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(false));
    await late.release();

    await waitFor(() => expect(within(row(/Story/)).getByRole("img", { name: "スター" })).toBeInTheDocument());
    expect(row(/Story/)).toHaveAttribute("data-read", "false");
    expect((await actions()).getByRole("button", { name: "既読にする" })).toBeInTheDocument();
  });

  it("fetches the list it stopped again once the change is stored", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    const { user, hold, requests } = await openInAll(server, id);
    const late = hold(listFetch);
    await user.keyboard("s");
    await waitFor(() => expect(late.held()).toBe(1));

    await user.keyboard("m");
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(false));

    await waitFor(() => expect(late.held()).toBe(2));
    expect(requests.findLastIndex(listFetch)).toBeGreaterThan(requests.findLastIndex(patchOf(id)));
    await late.release();

    await waitFor(() => expect(row(/Story/)).toHaveAttribute("data-read", "false"));
    expect(within(row(/Story/)).getByRole("img", { name: "スター" })).toBeInTheDocument();
  });

  it("sends a second change of the same article only after the first is answered", async () => {
    const server = makeServer();
    const id = server.article(server.category().id, { title: "Story" });
    const { user, hold, requests } = await openInAll(server, id);
    const slow = hold(patchOf(id));
    expect(patches(requests)).toHaveLength(1);

    await user.keyboard("m");
    await waitFor(() => expect(slow.held()).toBe(1));
    await user.keyboard("m");

    expect(row(/Story/)).toHaveAttribute("data-read", "true");
    expect(patches(requests)).toHaveLength(2);
    await slow.release();
    await waitFor(() => expect(patches(requests)).toHaveLength(3));
    await waitFor(() => expect(getArticle(server.db, id).isRead).toBe(true));
    expect(row(/Story/)).toHaveAttribute("data-read", "true");
  });

  it("sends a change of another article without waiting for one under way", async () => {
    const server = makeServer();
    const [first, second] = articles(server, server.category().id, [{ title: "Story" }, { title: "Other" }]);
    const { user, hold, requests } = await openInAll(server, first!);
    const slow = hold(patchOf(first!));

    await user.keyboard("m");
    await waitFor(() => expect(slow.held()).toBe(1));
    await user.keyboard("k");
    await screen.findByRole("heading", { level: 2, name: "Other" });

    await waitFor(() => expect(requests.some(patchOf(second!))).toBe(true));
    await waitFor(() => expect(getArticle(server.db, second!).isRead).toBe(true));
    await slow.release();
    await waitFor(() => expect(getArticle(server.db, first!).isRead).toBe(false));
  });
});

describe("events", () => {
  function seeded() {
    const server = makeServer("2026-03-10T12:00:00.000Z");
    const category = server.category("Local events", "event");
    const event = (title: string, startsAt: string, endsAt: string, more: { venue?: string; fee?: string; registration?: "required" | "not_required" | "unknown" } = {}) =>
      server.article(category.id, {
        title,
        kind: "event",
        event: { key: title, startsAt, endsAt, venue: more.venue ?? null, fee: more.fee ?? null, registration: more.registration ?? "unknown" },
      });
    event("Finished fair", "2026-03-09T10:00:00.000Z", "2026-03-09T16:00:00.000Z");
    event("Later meetup", "2026-03-13T19:00:00.000Z", "2026-03-13T21:00:00.000Z");
    event("Morning class", "2026-03-11T10:00:00.000Z", "2026-03-11T12:00:00.000Z", { venue: "City Hall", registration: "required" });
    event("Evening talk", "2026-03-11T18:00:00.000Z", "2026-03-11T20:00:00.000Z", { venue: "Library", fee: "500円", registration: "not_required" });
    event("Week-long festival", "2026-03-08T00:00:00.000Z", "2026-03-12T23:59:59.999Z");
    return { server, event };
  }

  it("groups the events that have not ended by day, soonest first, with those under way on top", async () => {
    const { server } = seeded();
    renderApp({ server, route: "/c/local-events" });

    const events = await screen.findByRole("region", { name: "イベントの一覧" });
    await within(events).findByRole("link", { name: /Morning class/ });
    const groups = within(events).getAllByRole("group");
    expect(groups.map((group) => group.getAttribute("aria-label"))).toEqual(["開催中", "3月11日 水曜日", "3月13日 金曜日"]);
    expect(within(groups[1]!).getAllByRole("listitem").map((item) => item.querySelector("[data-title]")?.textContent)).toEqual([
      "Morning class",
      "Evening talk",
    ]);
    expect(within(events).queryByText("Finished fair")).not.toBeInTheDocument();
  });

  it("shows time, venue and registration on a row, and no fee when the fee is unknown", async () => {
    const { server } = seeded();
    renderApp({ server, route: "/c/local-events" });

    const morning = (await screen.findByRole("link", { name: /Morning class/ })).closest("li")!;
    expect(morning).toHaveTextContent("10:00 から 12:00");
    expect(morning).toHaveTextContent("City Hall");
    expect(morning).toHaveTextContent("要申込");
    expect(morning).not.toHaveTextContent("円");
    const evening = screen.getByRole("link", { name: /Evening talk/ }).closest("li")!;
    expect(evening).toHaveTextContent("500円");
    expect(evening).toHaveTextContent("申込不要");
  });

  it("opens an event like any article, with its date and venue above the body", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server, route: "/c/local-events" });

    await user.click(await screen.findByRole("link", { name: /Morning class/ }));

    await screen.findByRole("heading", { level: 2, name: "Morning class" });
    expect(article()).toHaveTextContent("3月11日");
    expect(article()).toHaveTextContent("City Hall");
  });

  it("says 未読 on an unread event, marks the selected one, and takes the focus along with j", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server, route: "/c/local-events" });

    const morning = await screen.findByRole("link", { name: /^未読。Morning class/ });
    await user.click(morning);
    await screen.findByRole("heading", { level: 2, name: "Morning class" });
    expect(morning.closest("li")!.querySelector("[data-selected-mark]")).not.toBeNull();
    await user.keyboard("j");

    const evening = screen.getByRole("link", { name: /Evening talk/ });
    await waitFor(() => expect(evening).toHaveAttribute("aria-current", "true"));
    expect(evening).toHaveFocus();
    expect(evening.closest("li")!.querySelector("[data-selected-mark]")).not.toBeNull();
    expect(morning.closest("li")!.querySelector("[data-selected-mark]")).toBeNull();
  });

  const eventList = () => screen.getByRole("region", { name: "イベントの一覧" });
  const EMPTY = "これから開催されるイベントはありません。";

  /** Holds or fails the requests for the list of events while `state` says so; the rest go through. */
  function watchEventList(server: TestServer) {
    const state: { hold: boolean; fail: boolean; release: () => void } = { hold: false, fail: false, release: () => {} };
    const original = server.app.request.bind(server.app);
    server.app.request = ((input: string, init?: RequestInit) => {
      if (!/\/articles\?.*kind=event/.test(String(input))) return original(input, init);
      if (state.fail) return Promise.resolve(new Response(JSON.stringify({ error: { code: "internal", message: "boom" } }), { status: 500 }));
      if (state.hold) return new Promise<Response>((resolve) => (state.release = () => resolve(original(input, init) as Promise<Response>)));
      return original(input, init);
    }) as typeof server.app.request;
    onTestFinished(() => {
      server.app.request = original;
    });
    return state;
  }

  it("says that it is loading while the events are fetched, not that there are none", async () => {
    const { server } = seeded();
    const state = watchEventList(server);
    state.hold = true;
    renderApp({ server, route: "/c/local-events" });

    expect(await within(await screen.findByRole("region", { name: "イベントの一覧" })).findByText("読み込み中…")).toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    state.hold = false;
    state.release();
    await within(eventList()).findByRole("link", { name: /Morning class/ });
    expect(screen.queryByText("読み込み中…")).not.toBeInTheDocument();
  });

  it("says why the events could not be fetched, and fetches them again on もう一度試す", async () => {
    const { server } = seeded();
    const state = watchEventList(server);
    state.fail = true;
    const { user } = renderApp({ server, route: "/c/local-events" });

    const alert = await within(await screen.findByRole("region", { name: "イベントの一覧" })).findByRole("alert");
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    state.fail = false;
    await user.click(within(alert).getByRole("button", { name: "もう一度試す" }));

    await within(eventList()).findByRole("link", { name: /Morning class/ });
    expect(within(eventList()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says that there are none only once the fetch has succeeded", async () => {
    const server = makeServer("2026-03-10T12:00:00.000Z");
    server.category("Local events", "event");
    renderApp({ server, route: "/c/local-events" });
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  });

  it("loads the events past the first 50 on さらに読み込む", async () => {
    const server = makeServer("2026-03-10T12:00:00.000Z");
    const category = server.category("Local events", "event");
    for (let index = 0; index < 51; index += 1) {
      const day = String(11 + Math.floor(index / 10)).padStart(2, "0");
      const hour = String(8 + (index % 10)).padStart(2, "0");
      server.article(category.id, {
        title: `Event ${index + 1}`,
        kind: "event",
        event: { key: `e${index}`, startsAt: `2026-03-${day}T${hour}:00:00.000Z`, endsAt: `2026-03-${day}T${hour}:30:00.000Z`, venue: null, fee: null, registration: "unknown" },
      });
    }
    const { user } = renderApp({ server, route: "/c/local-events" });

    await within(await screen.findByRole("region", { name: "イベントの一覧" })).findByText("Event 50");
    expect(within(eventList()).queryByText("Event 51")).not.toBeInTheDocument();
    await user.click(within(eventList()).getByRole("button", { name: "さらに読み込む" }));

    await within(eventList()).findByText("Event 51");
    expect(within(eventList()).queryByRole("button", { name: "さらに読み込む" })).not.toBeInTheDocument();
  });

  it("fetches the events again on 読み直す", async () => {
    const { server, event } = seeded();
    const { user } = renderApp({ server, route: "/c/local-events" });
    await within(await screen.findByRole("region", { name: "イベントの一覧" })).findByRole("link", { name: /Morning class/ });

    event("Just announced", "2026-03-14T10:00:00.000Z", "2026-03-14T12:00:00.000Z");
    await user.click(within(eventList()).getByRole("button", { name: "読み直す" }));

    expect(await within(eventList()).findByRole("link", { name: /Just announced/ })).toBeInTheDocument();
  });

  it("marks the events of the category read with すべて既読にする, and offers the undo", async () => {
    const { server } = seeded();
    const other = server.article(server.category("Tools").id, { title: "Other news" });
    server.clock.advance(MINUTE);
    const { user } = renderApp({ server, route: "/c/local-events" });
    await within(await screen.findByRole("region", { name: "イベントの一覧" })).findByRole("link", { name: /Morning class/ });
    expect(within(eventList()).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(viewItems()).not.toContain("古い順");

    await user.click(within(eventList()).getByRole("button", { name: "すべて既読にする" }));

    // The event that has ended is in no list, so it is not counted.
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("4件を既読にしました");
    expect(getArticle(server.db, other).isRead).toBe(false);
    await waitFor(() => expect(within(eventList()).getByRole("link", { name: /Morning class/ }).closest("li")).toHaveAttribute("data-read", "true"));
    expect(within(eventList()).queryByRole("button", { name: "すべて既読にする" })).not.toBeInTheDocument();

    await user.click(within(status).getByRole("button", { name: "取り消す" }));
    await waitFor(() => expect(within(eventList()).getByRole("link", { name: /Morning class/ }).closest("li")).toHaveAttribute("data-read", "false"));
  });

  it("does not send a lower bound of importance left in the address", async () => {
    const { server } = seeded();
    const ids = server.db.prepare("SELECT id FROM articles WHERE kind = 'event' AND event_ends_at >= ?").all("2026-03-10T12:00:00.000Z").map((entry) => entry.id as number);
    server.db.prepare("UPDATE articles SET importance = 2").run();
    server.clock.advance(MINUTE);
    const { user } = renderApp({ server, route: "/c/local-events?min=4" });
    await within(await screen.findByRole("region", { name: "イベントの一覧" })).findByRole("link", { name: /Morning class/ });

    await user.keyboard("{Shift>}A{/Shift}");

    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual(ids.map(() => true)));
  });
});

describe("an article that other feeds delivered too", () => {
  /** Feed A keeps an article; feeds B and C delivered it too, recorded as its duplicates. */
  function duplicated() {
    const server = makeServer();
    const category = server.category("Tools");
    const feed = (title: string) => insertFeed(server.db, { url: `https://${title.toLowerCase().replace(/\W+/g, "-")}.example.org/feed.xml`, title, categoryId: category.id }, server.clock).id;
    const [a, b, c] = [feed("Feed A"), feed("Feed B"), feed("Feed C")];
    const kept = seedFeedArticle(server.db, a!, { title: "Kept story", url: "https://news.example.org/1", storedAt: "2026-03-01T01:00:00.000Z" });
    const copyB = seedFeedArticle(server.db, b!, { title: "Copy in B", storedAt: "2026-03-01T02:00:00.000Z", duplicateOf: kept });
    const copyC = seedFeedArticle(server.db, c!, { title: "Copy in C", storedAt: "2026-03-01T03:00:00.000Z", duplicateOf: kept });
    const alone = seedFeedArticle(server.db, a!, { title: "Alone", url: "https://news.example.org/2" });
    return { server, category, a, b, c, kept, copyB, copyC, alone };
  }

  it("is listed once in the unread list", async () => {
    const { server } = duplicated();
    renderApp({ server, route: "/unread" });
    await within(list()).findByRole("link", { name: /Kept story/ });
    expect(rowTitles()).toEqual(expect.arrayContaining(["Kept story", "Alone"]));
    expect(rowTitles()).toHaveLength(2);
  });

  it("is listed once in the list of its category", async () => {
    const { server, category } = duplicated();
    renderApp({ server, route: `/c/${category.slug}` });
    await within(list()).findByRole("link", { name: /Kept story/ });
    expect(rowTitles()).not.toContain("Copy in B");
    expect(rowTitles()).not.toContain("Copy in C");
  });

  it("names the other feeds under the way to its page", async () => {
    const { server, kept } = duplicated();
    renderApp({ server, route: `/all/${kept}` });
    const pane = await screen.findByRole("article", { name: "記事" });
    const others = await within(pane).findByRole("region", { name: "ほかに配信した購読フィード" });
    expect(within(others).getAllByRole("link").map((link) => link.textContent)).toEqual(["Feed B", "Feed C"]);
    const open = within(pane).getByRole("link", { name: "元のページを開く" });
    expect(open.compareDocumentPosition(others) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("names no other feed for an article that only one feed delivered", async () => {
    const { server, alone } = duplicated();
    renderApp({ server, route: `/all/${alone}` });
    const pane = await screen.findByRole("article", { name: "記事" });
    await within(pane).findByRole("heading", { level: 2, name: "Alone" });
    expect(within(pane).queryByRole("region", { name: "ほかに配信した購読フィード" })).toBeNull();
  });
});

describe("a feed article and the generated article it was written into", () => {
  function summarized() {
    const server = makeServer();
    const category = server.category("Tools");
    const feed = insertFeed(server.db, { url: "https://lang.example.org/feed.xml", title: "Lang News", categoryId: category.id }, server.clock);
    const delivered = seedFeedArticle(server.db, feed.id, { title: "Rust 2.0 is out", url: "https://news.example.org/rust-2" });
    const alone = seedFeedArticle(server.db, feed.id, { title: "Alone", url: "https://news.example.org/alone" });
    const story = server.article(category.id, { title: "Rust 2.0 released" });
    const other = server.article(category.id, { title: "Unrelated story" });
    server.db.prepare("UPDATE articles SET summarized_in = ? WHERE id = ?").run(story, delivered);
    return { server, category, feed, delivered, alone, story, other };
  }

  it("leads from the feed article to the generated article", async () => {
    const { server, delivered, story } = summarized();
    const { user, path } = renderApp({ server, route: `/all/${delivered}` });
    const pane = await screen.findByRole("article", { name: "記事" });
    const section = await within(pane).findByRole("region", { name: "この記事をまとめた生成記事" });

    await user.click(within(section).getByRole("link", { name: "Rust 2.0 released" }));

    await waitFor(() => expect(path()).toBe(`/all/${story}`));
    expect(await within(screen.getByRole("article", { name: "記事" })).findByRole("heading", { level: 2, name: "Rust 2.0 released" })).toBeInTheDocument();
  });

  it("leads from the generated article to the feed article, in the list of its feed", async () => {
    const { server, feed, delivered, story } = summarized();
    const { user, path } = renderApp({ server, route: `/all/${story}` });
    const pane = await screen.findByRole("article", { name: "記事" });
    const section = await within(pane).findByRole("region", { name: "まとめた配信記事" });
    expect(section).toHaveTextContent("Lang News");

    await user.click(within(section).getByRole("link", { name: "Rust 2.0 is out" }));

    await waitFor(() => expect(path()).toBe(`/f/${feed.id}/${delivered}?read=1`));
    expect(await within(screen.getByRole("article", { name: "記事" })).findByRole("heading", { level: 2, name: "Rust 2.0 is out" })).toBeInTheDocument();
  });

  it("shows no generated article for a feed article no run wrote into one", async () => {
    const { server, alone } = summarized();
    renderApp({ server, route: `/all/${alone}` });
    const pane = await screen.findByRole("article", { name: "記事" });
    await within(pane).findByRole("heading", { level: 2, name: "Alone" });
    expect(within(pane).queryByRole("region", { name: "この記事をまとめた生成記事" })).toBeNull();
  });

  it("shows no feed articles for a generated article written without one", async () => {
    const { server, other } = summarized();
    renderApp({ server, route: `/all/${other}` });
    const pane = await screen.findByRole("article", { name: "記事" });
    await within(pane).findByRole("heading", { level: 2, name: "Unrelated story" });
    expect(within(pane).queryByRole("region", { name: "まとめた配信記事" })).toBeNull();
  });
});

describe("the recently read articles", () => {
  const at = (server: TestServer) => server.clock().toISOString();

  /** Article A of Security is opened at 09:00; at 10:00 mark all as read in Tools reads its three articles. */
  function readMistakenly() {
    const server = makeServer("2026-03-02T08:00:00.000Z");
    const security = server.category("Security");
    const tools = server.category("Tools");
    const a = server.article(security.id, { title: "Article A" });
    const [b1, b2, b3] = articles(server, tools.id, [{ title: "Tools 1" }, { title: "Tools 2" }, { title: "Tools 3" }]);
    server.clock.set("2026-03-02T09:00:00.000Z");
    setArticleFlags(server.db, a, { isRead: true }, at(server));
    server.clock.set("2026-03-02T10:00:00.000Z");
    markArticlesRead(server.db, { categoryId: tools.id, before: at(server) }, at(server));
    return { server, security, tools, a, ids: [b1!, b2!, b3!] };
  }

  it("lists what mark all as read read before the article opened earlier, and nothing read eight days ago", async () => {
    const { server } = readMistakenly();
    setArticleFlags(server.db, server.article(server.category("Old").id, { title: "Read long ago" }), { isRead: true }, "2026-02-22T10:00:00.000Z");
    const { user } = renderApp({ server });

    await user.click(await within(nav()).findByRole("link", { name: "最近読んだ記事" }));

    expect(await screen.findByRole("heading", { level: 1, name: "最近読んだ記事" })).toBeInTheDocument();
    await waitFor(() => expect(rowTitles()).toEqual(["Tools 3", "Tools 2", "Tools 1", "Article A"]));
  });

  it("offers neither mark all as read, nor the read toggle, nor the importance toggle", async () => {
    const { server } = readMistakenly();
    renderApp({ server, route: "/recently-read" });
    await within(list()).findByRole("link", { name: /Article A/ });

    expect(screen.queryByRole("button", { name: "すべて既読にする" })).not.toBeInTheDocument();
    expect(viewItems()).not.toContain("既読も表示");
    expect(viewItems()).not.toContain("重要度4以上だけ");
    expect(screen.getByRole("button", { name: "読み直す" })).toBeInTheDocument();
  });

  it("says that nothing was read in the last seven days and opens the unread list", async () => {
    const server = makeServer();
    server.article(server.category().id, { title: "Still unread" });
    const { user, path } = renderApp({ server, route: "/recently-read" });

    expect(await screen.findByText("直近7日に読んだ記事はありません。")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "「未読」を開く" }));
    expect(path()).toBe("/unread");
    expect(await screen.findByRole("link", { name: /Still unread/ })).toBeInTheDocument();
  });

  it("shows on each row when it was read, for a generated and a feed article alike, and the update time elsewhere", async () => {
    const server = makeServer("2026-03-01T18:00:00.000Z");
    const category = server.category("Security");
    const generatedArticle = server.article(category.id, { title: "Generated story" });
    const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: category.id }, server.clock);
    const feedArticle = seedFeedArticle(server.db, feed.id, { title: "Feed post", at: "2026-03-01T18:00:00.000Z" });
    server.clock.set("2026-03-02T09:00:00.000Z");
    setArticleFlags(server.db, generatedArticle, { isRead: true }, at(server));
    server.clock.set("2026-03-02T09:15:00.000Z");
    setArticleFlags(server.db, feedArticle, { isRead: true }, at(server));
    const { user } = renderApp({ server, route: "/recently-read" });

    await within(list()).findByRole("link", { name: /Feed post/ });
    expect(row(/Generated story/)).toHaveTextContent("09:00");
    expect(row(/Feed post/)).toHaveTextContent("09:15");

    await user.click(within(nav()).getByRole("link", { name: /^すべて/ }));
    await waitFor(() => expect(row(/Generated story/)).toHaveTextContent("昨日"));
  });

  it("keeps a row put back to unread where it was, as unread, through the refresh every minute, until 更新", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { server, ids } = readMistakenly();
      const { user } = renderApp({ server, route: "/recently-read" });
      await within(list()).findByRole("link", { name: /Tools 2/ });
      await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).not.toHaveTextContent(/\d/));

      await user.click(row(/Tools 2/).querySelector("a")!);
      await user.click(await (await actions()).findByRole("button", { name: "未読に戻す" }));

      await waitFor(() => expect(getArticle(server.db, ids[1]!).isRead).toBe(false));
      await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("1"));
      await waitFor(() => expect(row(/Tools 2/)).toHaveAttribute("data-read", "false"));
      expect(rowTitles()).toEqual(["Tools 3", "Tools 2", "Tools 1", "Article A"]);
      expect(row(/Tools 2/)).toHaveTextContent("10:00");

      await vi.advanceTimersByTimeAsync(61_000);
      await waitFor(() => expect(rowTitles()).toEqual(["Tools 3", "Tools 2", "Tools 1", "Article A"]));
      expect(row(/Tools 2/)).toHaveAttribute("data-read", "false");

      await user.click(screen.getByRole("button", { name: "読み直す" }));
      await waitFor(() => expect(rowTitles()).toEqual(["Tools 3", "Tools 1", "Article A"]));
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a row put back to unread once another list is chosen", async () => {
    const { server, a } = readMistakenly();
    const { user } = renderApp({ server, route: `/recently-read/${a}` });
    await user.click(await (await actions()).findByRole("button", { name: "未読に戻す" }));
    await waitFor(() => expect(row(/Article A/)).toHaveAttribute("data-read", "false"));

    await user.click(within(nav()).getByRole("link", { name: /^スター/ }));
    await screen.findByRole("heading", { level: 1, name: "スター" });
    await user.click(within(nav()).getByRole("link", { name: "最近読んだ記事" }));

    await waitFor(() => expect(rowTitles()).toEqual(["Tools 3", "Tools 2", "Tools 1"]));
  });

  it("shows the list and the open article again after a reload", async () => {
    const { server, a } = readMistakenly();
    renderApp({ server, route: `/recently-read/${a}` });

    expect(await screen.findByRole("heading", { level: 2, name: "Article A" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "最近読んだ記事" })).toBeInTheDocument();
    await waitFor(() => expect(within(list()).getByRole("link", { name: /Article A/ })).toHaveAttribute("aria-current", "true"));
    expect(getArticle(server.db, a).readAt).toBe("2026-03-02T09:00:00.000Z");
  });
});

describe("keys on the list and the article", () => {
  it("takes the focus to the row j selects when the focus was on the list", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "Third" }, { title: "Second" }, { title: "First" }]);
    const { user } = renderApp({ server, route: "/all" });

    await user.click(await screen.findByRole("link", { name: /First/ }));
    await screen.findByRole("heading", { level: 2, name: "First" });
    await user.keyboard("j");

    const second = within(list()).getByRole("link", { name: /Second/ });
    await waitFor(() => expect(second).toHaveAttribute("aria-current", "true"));
    expect(second).toHaveFocus();
    await user.keyboard("k");
    const first = within(list()).getByRole("link", { name: /First/ });
    await waitFor(() => expect(first).toHaveAttribute("aria-current", "true"));
    expect(first).toHaveFocus();
  });

  it("leaves the focus where it is when j is pressed outside the list", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "Second" }, { title: "First" }]);
    const { user } = renderApp({ server, route: "/all" });

    await user.click(await screen.findByRole("link", { name: /First/ }));
    const heading = await screen.findByRole("heading", { level: 2, name: "First" });
    await user.click(heading);
    expect(heading).toHaveFocus();
    await user.keyboard("j");

    await screen.findByRole("heading", { level: 2, name: "Second" });
    await waitFor(() => expect(within(list()).getByRole("link", { name: /Second/ })).toHaveAttribute("aria-current", "true"));
    expect(list()).not.toContainElement(document.activeElement as HTMLElement);
  });

  it("marks the list as read with Shift+A, and offers the undo", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const ids = articles(server, category.id, [{ title: "One" }, { title: "Two" }, { title: "Three" }]);
    const { user } = renderApp({ server, route: "/c/security" });
    await screen.findByRole("link", { name: /Three/ });

    await user.keyboard("{Shift>}A{/Shift}");

    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([true, true, true]));
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("3件を既読にしました");
    await user.click(within(status).getByRole("button", { name: "取り消す" }));
    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([false, false, false]));
  });

  it("marks the events of an event category read with Shift+A, and offers the undo", async () => {
    const server = makeServer("2026-03-10T12:00:00.000Z");
    const category = server.category("Local events", "event");
    const ids = ["Morning class", "Evening talk"].map((title, index) =>
      server.article(category.id, {
        title,
        kind: "event",
        event: { key: title, startsAt: `2026-03-11T1${index}:00:00.000Z`, endsAt: `2026-03-11T1${index}:30:00.000Z`, venue: null, fee: null, registration: "unknown" },
      }),
    );
    server.clock.advance(MINUTE);
    const { user } = renderApp({ server, route: "/c/local-events" });
    await screen.findByRole("link", { name: /Evening talk/ });

    await user.keyboard("{Shift>}A{/Shift}");

    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([true, true]));
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("2件を既読にしました");
    await user.click(within(status).getByRole("button", { name: "取り消す" }));
    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([false, false]));
  });

  it("marks nothing with Shift+A in an event category without unread events", async () => {
    const server = makeServer("2026-03-10T12:00:00.000Z");
    const category = server.category("Local events", "event");
    const id = server.article(category.id, {
      title: "Morning class",
      kind: "event",
      event: { key: "class", startsAt: "2026-03-11T10:00:00.000Z", endsAt: "2026-03-11T12:00:00.000Z", venue: null, fee: null, registration: "unknown" },
    });
    setArticleFlags(server.db, id, { isRead: true }, server.clock().toISOString());
    const { user, requests } = renderApp({ server, route: "/c/local-events" });
    await screen.findByRole("link", { name: /Morning class/ });
    expect(screen.queryByRole("button", { name: "すべて既読にする" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "読み直す" })).toBeInTheDocument();

    await user.keyboard("{Shift>}A{/Shift}");

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests.some((request) => request.startsWith("POST") && request.includes("mark-read"))).toBe(false);
  });

  it("marks nothing with Shift+A in the recently read articles", async () => {
    const server = makeServer();
    const read = server.article(server.category("Tools").id, { title: "Read one" });
    setArticleFlags(server.db, read, { isRead: true }, server.clock().toISOString());
    server.article(server.category("Security").id, { title: "Still unread" });
    const { user, requests } = renderApp({ server, route: "/recently-read" });
    await within(list()).findByRole("link", { name: /Read one/ });

    await user.keyboard("{Shift>}A{/Shift}");

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests.some((request) => request.startsWith("POST") && request.includes("mark-read"))).toBe(false);
  });

  it("refreshes the list and the counts with r, without fetching the feed", async () => {
    const server = makeServer();
    const category = server.category("Tools");
    const feed = insertFeed(server.db, { url: "https://feed.example.org/feed.xml", title: "Feed", categoryId: category.id }, server.clock);
    seedFeedArticle(server.db, feed.id, { title: "Already here" });
    const { user, requests } = renderApp({ server, route: `/f/${feed.id}` });
    await screen.findByRole("link", { name: /Already here/ });
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("1"));

    seedFeedArticle(server.db, feed.id, { title: "Just arrived" });
    await user.keyboard("r");

    expect(await screen.findByRole("link", { name: /Just arrived/ })).toBeInTheDocument();
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("2"));
    expect(requests.some((request) => request.includes("/fetch"))).toBe(false);
  });

  it("adds the read articles with u, and takes them away again", async () => {
    const server = makeServer();
    const a = server.category("Security");
    const [, read] = articles(server, a.id, [{ title: "A unread" }, { title: "A read" }]);
    setArticleFlags(server.db, read!, { isRead: true }, server.clock().toISOString());
    const { user, path } = renderApp({ server, route: "/c/security" });
    await screen.findByRole("link", { name: /A unread/ });

    await user.keyboard("u");
    expect(await screen.findByRole("link", { name: /A read/ })).toBeInTheDocument();
    expect(viewInUse()).toContain("既読も表示");
    expect(path()).toBe("/c/security?read=1");

    await user.keyboard("u");
    await waitFor(() => expect(rowTitles()).toEqual(["A unread"]));
    expect(viewInUse()).not.toContain("既読も表示");
  });

  it("changes nothing with u in the unread list, which has no such toggle", async () => {
    const server = makeServer();
    articles(server, server.category().id, [{ title: "Only" }]);
    const { user, path } = renderApp({ server, route: "/unread" });
    await screen.findByRole("link", { name: /Only/ });

    await user.keyboard("u");

    expect(path()).toBe("/unread");
    expect(rowTitles()).toEqual(["Only"]);
  });
});

describe("Space through the article", () => {
  /** jsdom lays nothing out: the article pane is 400px tall and holds `height` pixels. */
  function layOut(height: number): HTMLElement {
    const pane = document.querySelector<HTMLElement>("[data-article-scroll]")!;
    Object.defineProperty(pane, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(pane, "scrollHeight", { configurable: true, value: height });
    return pane;
  }

  function seeded() {
    const server = makeServer();
    const category = server.category();
    const [older, newer] = articles(server, category.id, [{ title: "Older story" }, { title: "Newer story" }]);
    return { server, older: older!, newer: newer! };
  }

  it("scrolls a long body down by a screen less a line, and back up with Shift+Space", async () => {
    const { server, newer } = seeded();
    const { user, path } = renderApp({ server, route: `/all/${newer}` });
    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    const pane = layOut(2000);

    await user.keyboard(" ");
    expect(pane.scrollTop).toBe(400 - 33);
    await user.keyboard(" ");
    expect(pane.scrollTop).toBe(2 * (400 - 33));

    await user.keyboard("{Shift>} {/Shift}");
    expect(pane.scrollTop).toBe(400 - 33);
    expect(path()).toBe(`/all/${newer}`);
  });

  it("keeps a line of the larger text in view when the browser's font size is doubled", async () => {
    setFontSize(32);
    const { server, newer } = seeded();
    const { user } = renderApp({ server, route: `/all/${newer}`, width: 2400 });
    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    const pane = layOut(2000);

    await user.keyboard(" ");
    expect(pane.scrollTop).toBe(400 - 66);
  });

  it("moves to the next article at the end of the body, and shows it from the top", async () => {
    const { server, newer, older } = seeded();
    const { user, path } = renderApp({ server, route: `/all/${newer}` });
    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    const pane = layOut(1000);
    pane.scrollTop = 600;

    await user.keyboard(" ");

    expect(await screen.findByRole("heading", { level: 2, name: "Older story" })).toBeInTheDocument();
    expect(path()).toBe(`/all/${older}`);
    expect(pane.scrollTop).toBe(0);
  });

  it("takes the focus to the next row at the end of the body when the focus was on the list", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server, route: "/all" });

    await user.click(await screen.findByRole("link", { name: /Newer story/ }));
    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    layOut(400);
    await user.keyboard(" ");

    const older = within(list()).getByRole("link", { name: /Older story/ });
    await waitFor(() => expect(older).toHaveAttribute("aria-current", "true"));
    expect(older).toHaveFocus();
  });

  it("moves to the next article at once when the body fits", async () => {
    const { server, newer } = seeded();
    const { user } = renderApp({ server, route: `/all/${newer}` });
    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    layOut(400);

    await user.keyboard(" ");

    expect(await screen.findByRole("heading", { level: 2, name: "Older story" })).toBeInTheDocument();
  });

  it("moves to the previous article with Shift+Space at the top of the body", async () => {
    const { server, older } = seeded();
    const { user } = renderApp({ server, route: `/all/${older}` });
    await screen.findByRole("heading", { level: 2, name: "Older story" });
    layOut(2000);

    await user.keyboard("{Shift>} {/Shift}");

    expect(await screen.findByRole("heading", { level: 2, name: "Newer story" })).toBeInTheDocument();
  });

  it("selects the article j would select when no article is shown", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server, route: "/all" });
    await screen.findByRole("link", { name: /Newer story/ });

    await user.keyboard(" ");

    expect(await screen.findByRole("heading", { level: 2, name: "Newer story" })).toBeInTheDocument();
  });

  it("leaves Space to the star button, which it presses", async () => {
    const { server, newer } = seeded();
    const { user, path } = renderApp({ server, route: `/all/${newer}` });
    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    const pane = layOut(2000);

    (await actions()).getByRole("button", { name: "スターを付ける" }).focus();
    await user.keyboard(" ");

    expect(await (await actions()).findByRole("button", { name: "スターを外す" })).toBeInTheDocument();
    expect(pane.scrollTop).toBe(0);
    expect(path()).toBe(`/all/${newer}`);
  });

  it("leaves Space to the button of the menu above the list, which it opens, and scrolls nothing", async () => {
    const { server, newer } = seeded();
    const { user, path } = renderApp({ server, route: `/unread/${newer}` });
    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    const pane = layOut(2000);

    viewButton()!.focus();
    await user.keyboard(" ");

    // Space again chooses the item the menu opened on: the order in use, so nothing changes.
    expect(await screen.findByRole("menu", { name: "表示" })).toBeInTheDocument();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitemcheckbox", { name: "重要度4以上だけ" })).toHaveFocus();
    await user.keyboard(" ");

    await waitFor(() => expect(path()).toBe(`/unread/${newer}?min=4`));
    expect(pane.scrollTop).toBe(0);
  });

  it("does nothing, nor do s and m, on the path of a feed that does not exist after すべて was read", async () => {
    const { server, newer } = seeded();
    const { user, requests } = renderApp({ server, route: `/all/${newer}`, browserHistory: true });
    await screen.findByRole("heading", { level: 2, name: "Newer story" });
    await waitFor(() => expect(getArticle(server.db, newer).isRead).toBe(true));
    await act(async () => {
      window.history.pushState(null, "", "/f/999");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(await screen.findByText("この購読フィードはありません。")).toBeInTheDocument();
    const before = requests.length;

    await user.keyboard("s");
    await user.keyboard("m");
    await user.keyboard(" ");

    expect(window.location.pathname).toBe("/f/999");
    expect(requests.slice(before).filter((request) => request.includes("/articles/"))).toEqual([]);
    expect(getArticle(server.db, newer)).toMatchObject({ starred: false, isRead: true });
  });

  it("moves with j after a switch in the menu above the list", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const [older, newer] = articles(server, category.id, [{ title: "Older story" }, { title: "Newer story" }]);
    const { user, path } = renderApp({ server, route: `/c/security/${newer}` });
    await screen.findByRole("heading", { level: 2, name: "Newer story" });

    await switchView(user, "既読も表示");
    expect(viewButton()).toHaveFocus();
    await user.keyboard("j");

    await waitFor(() => expect(path()).toMatch(new RegExp(`^/c/security/${older}`)));
  });
});

describe("the browser's history while moving with keys", () => {
  function seeded() {
    const server = makeServer();
    const category = server.category();
    const [third, second, first] = articles(server, category.id, [{ title: "Third story" }, { title: "Second story" }, { title: "First story" }]);
    return { server, first: first!, second: second!, third: third! };
  }
  const here = () => window.location.pathname;

  it("goes back from j and k to the list the first article was opened from", async () => {
    const { server, second, third } = seeded();
    const { user } = renderApp({ server, route: "/all", browserHistory: true });
    await user.click(await screen.findByRole("link", { name: /First story/ }));
    await screen.findByRole("heading", { level: 2, name: "First story" });

    await user.keyboard("j");
    await waitFor(() => expect(here()).toBe(`/all/${second}`));
    await user.keyboard("j");
    await waitFor(() => expect(here()).toBe(`/all/${third}`));
    await user.keyboard("k");
    await waitFor(() => expect(here()).toBe(`/all/${second}`));

    await back();
    await waitFor(() => expect(here()).toBe("/all"));
    for (const name of ["First story", "Second story", "Third story"]) {
      expect(screen.queryByRole("heading", { level: 2, name })).not.toBeInTheDocument();
    }
  });

  it("adds an entry when j opens the first article, so that back closes it", async () => {
    const { server, first } = seeded();
    const { user } = renderApp({ server, route: "/all", browserHistory: true });
    await screen.findByRole("link", { name: /First story/ });

    await user.keyboard("j");
    await waitFor(() => expect(here()).toBe(`/all/${first}`));

    await back();
    await waitFor(() => expect(here()).toBe("/all"));
  });

  it("still adds an entry when a row is clicked while an article is open", async () => {
    const { server, first, second } = seeded();
    const { user } = renderApp({ server, route: "/all", browserHistory: true });
    await user.click(await screen.findByRole("link", { name: /First story/ }));
    await waitFor(() => expect(here()).toBe(`/all/${first}`));
    await user.click(screen.getByRole("link", { name: /Second story/ }));
    await waitFor(() => expect(here()).toBe(`/all/${second}`));

    await back();
    await waitFor(() => expect(here()).toBe(`/all/${first}`));
  });

  it("adds no entry when Space moves on at the end of the body", async () => {
    const { server, second } = seeded();
    const { user } = renderApp({ server, route: "/all", browserHistory: true });
    await user.click(await screen.findByRole("link", { name: /First story/ }));
    await screen.findByRole("heading", { level: 2, name: "First story" });
    const pane = document.querySelector<HTMLElement>("[data-article-scroll]")!;
    Object.defineProperty(pane, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(pane, "scrollHeight", { configurable: true, value: 400 });
    // Space is left to a focused button; the row clicked keeps nothing that Space would press.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

    await user.keyboard(" ");
    await waitFor(() => expect(here()).toBe(`/all/${second}`));

    await back();
    await waitFor(() => expect(here()).toBe("/all"));
  });
});

describe("the order of a list", () => {
  const sortButton = () => viewButton()!;

  /** Tools holds three generated articles a minute apart and a feed with two older articles. */
  function seeded() {
    const server = makeServer();
    const tools = server.category("Tools");
    const blog = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: tools.id }, server.clock);
    seedFeedArticle(server.db, blog.id, { title: "Blog old", at: "2026-02-27T00:00:00.000Z" });
    seedFeedArticle(server.db, blog.id, { title: "Blog new", at: "2026-02-28T00:00:00.000Z" });
    const ids = articles(server, tools.id, [{ title: "First" }, { title: "Second" }, { title: "Third" }]);
    return { server, tools, blog, ids };
  }

  it("names the order in use before it is opened: newest first for a feed never changed", async () => {
    const { server, blog } = seeded();
    renderApp({ server, route: `/f/${blog.id}` });
    await screen.findByRole("link", { name: /Blog new/ });

    expect(viewInUse()).toContain("並び順：新しい順");
    expect(sortButton()).toHaveAttribute("aria-expanded", "false");
    expect(rowTitles()).toEqual(["Blog new", "Blog old"]);
  });

  it("lists the entry from its oldest article once oldest first is chosen, keeps the open article, and stores the choice", async () => {
    const { server, tools } = seeded();
    const { user } = renderApp({ server, route: "/c/tools" });
    await user.click(await within(list()).findByRole("link", { name: /Second/ }));
    await screen.findByRole("heading", { level: 2, name: "Second" });
    expect(rowTitles()).toEqual(["Third", "Second", "First", "Blog new", "Blog old"]);

    await user.click(sortButton());
    const menu = screen.getByRole("group", { name: "並び順" });
    expect(within(menu).getAllByRole("menuitemradio").map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([
      ["✓新しい順", "true"],
      ["古い順", "false"],
      ["関連度順", "false"],
    ]);
    await user.click(within(menu).getByRole("menuitemradio", { name: "古い順" }));

    await waitFor(() => expect(rowTitles()).toEqual(["Blog old", "Blog new", "First", "Second", "Third"]));
    expect(viewInUse()).toContain("並び順：古い順");
    expect(screen.getByRole("heading", { level: 2, name: "Second" })).toBeInTheDocument();
    await waitFor(() => expect(listListViews(server.db).items).toEqual([{ key: `category-${tools.id}`, sort: "oldest", format: "standard" }]));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("lists the entry by relevance once that is chosen, without showing the relevance, and stores the choice", async () => {
    const { server, tools, ids } = seeded();
    // First is the most important; Blog old has a feed often opened and a highlight term.
    server.db.prepare("UPDATE articles SET importance = 5 WHERE id = ?").run(ids[0]!);
    server.db.prepare("UPDATE articles SET feed_score = 1, term_match = 1 WHERE title = 'Blog old'").run();
    const { user } = renderApp({ server, route: "/c/tools" });
    await screen.findByRole("link", { name: /Third/ });
    const rowsBefore = within(list()).getAllByRole("link").map((row) => row.textContent);

    await user.click(sortButton());
    await user.click(within(screen.getByRole("group", { name: "並び順" })).getByRole("menuitemradio", { name: "関連度順" }));

    await waitFor(() => expect(rowTitles()).toEqual(["First", "Third", "Second", "Blog old", "Blog new"]));
    expect(viewInUse()).toContain("並び順：関連度順");
    await waitFor(() => expect(listListViews(server.db).items).toEqual([{ key: `category-${tools.id}`, sort: "relevance", format: "standard" }]));
    // The rows read as they did: the same texts, in another order.
    expect(within(list()).getAllByRole("link").map((row) => row.textContent).sort()).toEqual([...rowsBefore].sort());
  });

  it("is chosen with the keyboard alone", async () => {
    const { server, ids } = seeded();
    const { user } = renderApp({ server, route: "/c/tools" });
    await screen.findByRole("link", { name: /Third/ });

    sortButton().focus();
    await user.keyboard("{Enter}");
    const menu = await screen.findByRole("group", { name: "並び順" });
    expect(within(menu).getByRole("menuitemradio", { name: "新しい順" })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(within(menu).getByRole("menuitemradio", { name: "古い順" })).toHaveFocus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(rowTitles()).toEqual(["Blog old", "Blog new", "First", "Second", "Third"]));
    expect(sortButton()).toHaveFocus();
    expect(getArticle(server.db, ids[0]!).isRead).toBe(false);

    await user.keyboard("{Enter}");
    await screen.findByRole("group", { name: "並び順" });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(viewInUse()).toContain("並び順：古い順");
  });

  it("is offered neither for an event category nor for the recently read articles", async () => {
    const server = makeServer("2026-03-10T12:00:00.000Z");
    const events = server.category("Local events", "event");
    server.article(events.id, {
      title: "Morning class",
      kind: "event",
      event: { key: "class", startsAt: "2026-03-11T10:00:00.000Z", endsAt: "2026-03-11T12:00:00.000Z", venue: null, fee: null, registration: "unknown" },
    });
    const read = server.article(server.category("Tools").id, { title: "Read one" });
    setArticleFlags(server.db, read, { isRead: true }, server.clock().toISOString());
    const { user } = renderApp({ server, route: "/c/local-events" });
    await screen.findByRole("link", { name: /Morning class/ });
    expect(viewItems()).not.toContain("古い順");

    await user.click(within(nav()).getByRole("link", { name: /最近読んだ記事/ }));
    await within(list()).findByRole("link", { name: /Read one/ });
    expect(viewItems()).not.toContain("古い順");
  });

  it("opens an entry in the order stored for it, whichever app stored it, and keeps it when the read articles are added", async () => {
    const { server, tools, ids } = seeded();
    setArticleFlags(server.db, ids[1]!, { isRead: true }, server.clock().toISOString());
    updateListView(server.db, `category-${tools.id}`, { sort: "oldest" });
    const { user } = renderApp({ server });
    await screen.findByRole("link", { name: /Third/ });
    expect(rowTitles()[0]).toBe("Third");

    await user.click(within(nav()).getByRole("link", { name: /^Tools/ }));
    await waitFor(() => expect(rowTitles()).toEqual(["Blog old", "Blog new", "First", "Third"]));
    expect(viewInUse()).toContain("並び順：古い順");

    await switchView(user, "既読も表示");
    await waitFor(() => expect(rowTitles()).toEqual(["Blog old", "Blog new", "First", "Second", "Third"]));
    expect(viewInUse()).toContain("並び順：古い順");
  });

  it("moves with j to the next older article", async () => {
    const { server, tools } = seeded();
    updateListView(server.db, `category-${tools.id}`, { sort: "oldest" });
    const { user } = renderApp({ server, route: "/c/tools" });
    await waitFor(() => expect(rowTitles()[0]).toBe("Blog old"));

    await user.keyboard("j");
    expect(await screen.findByRole("heading", { level: 2, name: "Blog old" })).toBeInTheDocument();
    await user.keyboard("j");
    expect(await screen.findByRole("heading", { level: 2, name: "Blog new" })).toBeInTheDocument();
  });

  it("marks all 120 articles read from an oldest first list of which 50 are loaded, and not one that came after", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const ids: number[] = [];
    for (let index = 0; index < 120; index += 1) {
      ids.push(server.article(category.id, { title: `Story ${index}` }));
      server.clock.advance(MINUTE);
    }
    updateListView(server.db, `category-${category.id}`, { sort: "oldest" });
    const { user } = renderApp({ server, route: "/c/security" });
    await waitFor(() => expect(rowTitles()[0]).toBe("Story 0"));
    expect(rowTitles()).toHaveLength(50);
    server.clock.advance(MINUTE);
    const late = server.article(category.id, { title: "Arrived late" });

    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));

    expect(await screen.findByRole("status")).toHaveTextContent("120件を既読にしました");
    expect(ids.every((id) => getArticle(server.db, id).isRead)).toBe(true);
    expect(getArticle(server.db, late).isRead).toBe(false);
  });

  it("adds what arrives to the end of an oldest first list with the refresh every minute, and keeps the article and the selection", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { server, tools, ids } = seeded();
      updateListView(server.db, `category-${tools.id}`, { sort: "oldest" });
      const { user } = renderApp({ server, route: `/c/tools/${ids[0]}?read=1` });
      await screen.findByRole("heading", { level: 2, name: "First" });
      await waitFor(() => expect(rowTitles()).toEqual(["Blog old", "Blog new", "First", "Second", "Third"]));
      server.clock.advance(MINUTE);
      server.article(tools.id, { title: "Arrived later" });

      await vi.advanceTimersByTimeAsync(61_000);

      await waitFor(() => expect(rowTitles()).toEqual(["Blog old", "Blog new", "First", "Second", "Third", "Arrived later"]));
      expect(screen.getByRole("heading", { level: 2, name: "First" })).toBeInTheDocument();
      expect(within(list()).getByRole("link", { name: /First/ })).toHaveAttribute("aria-current", "true");
      void user;
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes back to the order it had, and says so, when the order cannot be stored", async () => {
    const { server } = seeded();
    let offline = false;
    const { user } = renderApp({ server, route: "/c/tools", offline: () => offline });
    await screen.findByRole("link", { name: /Third/ });

    offline = true;
    await user.click(sortButton());
    await user.click(screen.getByRole("menuitemradio", { name: "古い順" }));

    expect(await screen.findByRole("status")).toHaveTextContent("並び順を保存できませんでした");
    expect(viewInUse()).toContain("並び順：新しい順");
    offline = false;
    await waitFor(() => expect(rowTitles()).toEqual(["Third", "Second", "First", "Blog new", "Blog old"]));
    expect(listListViews(server.db).items).toEqual([]);
  });

  it("offers the order by star time in the starred articles alone, lists them last starred first, and stores the choice", async () => {
    const { server, tools, ids } = seeded();
    // First is the oldest article and is starred last: by star time it comes first.
    setArticleFlags(server.db, ids[2]!, { starred: true }, server.clock().toISOString());
    server.clock.advance(MINUTE);
    setArticleFlags(server.db, ids[0]!, { starred: true }, server.clock().toISOString());
    const { user } = renderApp({ server, route: "/c/tools" });
    await screen.findByRole("link", { name: /Third/ });
    await user.click(sortButton());
    expect(within(screen.getByRole("group", { name: "並び順" })).getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual([
      "✓新しい順",
      "古い順",
      "関連度順",
    ]);
    await user.keyboard("{Escape}");

    await user.click(within(nav()).getByRole("link", { name: /スター/ }));
    await waitFor(() => expect(rowTitles()).toEqual(["Third", "First"]));
    await user.click(sortButton());
    const menu = screen.getByRole("group", { name: "並び順" });
    expect(within(menu).getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["✓新しい順", "古い順", "関連度順", "スターを付けた順"]);
    await user.click(within(menu).getByRole("menuitemradio", { name: "スターを付けた順" }));

    await waitFor(() => expect(rowTitles()).toEqual(["First", "Third"]));
    expect(viewInUse()).toContain("並び順：スターを付けた順");
    await waitFor(() => expect(listListViews(server.db).items).toEqual([{ key: "starred", sort: "starred", format: "standard" }]));
    void tools;
  });

  it("opens the starred articles by star time when the other app stored that order", async () => {
    const { server, ids } = seeded();
    setArticleFlags(server.db, ids[2]!, { starred: true }, server.clock().toISOString());
    server.clock.advance(MINUTE);
    setArticleFlags(server.db, ids[0]!, { starred: true }, server.clock().toISOString());
    updateListView(server.db, "starred", { sort: "starred" });
    renderApp({ server, route: "/starred" });

    await waitFor(() => expect(rowTitles()).toEqual(["First", "Third"]));
    expect(viewInUse()).toContain("並び順：スターを付けた順");
  });
});

describe("marking read what the list is scrolled past", () => {
  const ROW = 50;
  const VIEW = 200;
  /** Long enough for a request held back by a second to have gone and come back. */
  const SENT = { timeout: 3000 };

  const turnOn = () => window.localStorage.setItem("smarternews.scrollRead", "on");
  const pane = () => list().querySelector<HTMLElement>("[data-list-scroll]")!;
  const count = (name: RegExp) => within(nav()).getByRole("link", { name });

  /** jsdom lays nothing out: the list shows 200px, and every row of it is 50px tall. */
  function layOut(): void {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const item = this.closest("[data-list-scroll] li");
      const index = item?.parentElement ? [...item.parentElement.children].indexOf(item) : -1;
      const scrolled = item?.closest<HTMLElement>("[data-list-scroll]")?.scrollTop ?? 0;
      const top = index === -1 ? 0 : index * ROW - scrolled;
      const height = index === -1 ? VIEW : ROW;
      return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) };
    });
    const height = Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight")!;
    Object.defineProperty(Element.prototype, "clientHeight", {
      configurable: true,
      get(this: Element) {
        return this.hasAttribute("data-list-scroll") ? VIEW : 0;
      },
    });
    onTestFinished(() => {
      rect.mockRestore();
      Object.defineProperty(Element.prototype, "clientHeight", height);
    });
  }

  /** Scrolls the list so that its top is `top` pixels down, and lets the next frame look at it. */
  async function scrollTo(top: number, element: HTMLElement = pane()): Promise<void> {
    element.scrollTop = top;
    fireEvent.scroll(element);
    await act(() => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve())));
  }

  /** `count` unread articles in Security, the newest first in the list as "Story <count>" down to "Story 1". */
  function seeded(total = 6) {
    const server = makeServer();
    const security = server.category("Security");
    const tools = server.category("Tools");
    const ids = articles(
      server,
      security.id,
      Array.from({ length: total }, (_, index) => ({ title: `Story ${index + 1}` })),
    );
    articles(server, tools.id, [{ title: "Tool news" }]);
    // Newest first: the first row is the last id.
    return { server, security, tools, rows: [...ids].reverse() };
  }

  async function open(server: TestServer, route = "/c/security") {
    layOut();
    const rendered = renderApp({ server, route });
    await within(list()).findByRole("link", { name: /Story 1(?!\d)/ });
    // The first look, at the top of the list.
    await scrollTo(0);
    return rendered;
  }

  const isRead = (server: TestServer, id: number) => getArticle(server.db, id).isRead;
  const at = (server: TestServer) => server.clock().toISOString();

  it("marks read the rows wholly above the top, keeps them in place as read, and lowers the count without an undo", async () => {
    turnOn();
    const { server, rows } = seeded();
    await open(server);
    await waitFor(() => expect(count(/^Security/)).toHaveTextContent("6"));

    await scrollTo(3 * ROW);

    expect(rowTitles()).toEqual(["Story 6", "Story 5", "Story 4", "Story 3", "Story 2", "Story 1"]);
    expect(row(/Story 6/)).toHaveAttribute("data-read", "true");
    expect(row(/Story 4/)).toHaveAttribute("data-read", "true");
    expect(row(/Story 3/)).toHaveAttribute("data-read", "false");
    await waitFor(() => expect(rows.slice(0, 3).map((id) => isRead(server, id))).toEqual([true, true, true]), SENT);
    expect(isRead(server, rows[3]!)).toBe(false);
    await waitFor(() => expect(count(/^Security/)).toHaveTextContent("3"));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(rowTitles()).toEqual(["Story 6", "Story 5", "Story 4", "Story 3", "Story 2", "Story 1"]);
  });

  it("leaves a row unread while its bottom edge is still in view", async () => {
    turnOn();
    const { server, rows } = seeded();
    await open(server);

    await scrollTo(3 * ROW - 10);

    expect(row(/Story 4/)).toHaveAttribute("data-read", "false");
    await waitFor(() => expect(isRead(server, rows[1]!)).toBe(true), SENT);
    expect(isRead(server, rows[2]!)).toBe(false);
  });

  it("marks read every row of a fast scroll past thirty at once", async () => {
    turnOn();
    const { server, rows } = seeded(40);
    await open(server);

    await scrollTo(30 * ROW);

    await waitFor(() => expect(rows.filter((id) => isRead(server, id))).toEqual(rows.slice(0, 30)), SENT);
  });

  it("marks a feed article read, and the feed has one fewer unread", async () => {
    turnOn();
    const server = makeServer();
    const tools = server.category("Tools");
    const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: tools.id }, server.clock);
    const posts = [1, 2, 3].map((index) => seedFeedArticle(server.db, feed.id, { title: `Post ${index}`, at: `2026-03-01T0${index}:00:00.000Z` }));
    renderApp({ server, route: `/f/${feed.id}` });
    await within(list()).findByRole("link", { name: /Post 1/ });
    layOut();
    await scrollTo(0);
    await waitFor(() => expect(count(/^Blog/)).toHaveTextContent("3"));

    await scrollTo(ROW);

    await waitFor(() => expect(isRead(server, posts[2]!)).toBe(true), SENT);
    await waitFor(() => expect(count(/^Blog/)).toHaveTextContent("2"));
  });

  it("changes nothing while the setting is off, and puts no room below the list", async () => {
    const { server, rows } = seeded();
    await open(server);

    await scrollTo(6 * ROW);
    await new Promise((resolve) => setTimeout(resolve, 1200));

    expect(rows.map((id) => isRead(server, id))).toEqual(rows.map(() => false));
    expect(row(/Story 6/)).toHaveAttribute("data-read", "false");
    expect(pane().querySelector("[data-scroll-read-room]")).toBeNull();
  });

  it("puts room as tall as the list below it, so that the last row too goes past the top", async () => {
    turnOn();
    const { server, rows } = seeded(5);
    await open(server);

    await waitFor(() => expect(pane().querySelector("[data-scroll-read-room]")).toHaveStyle({ height: `${VIEW}px` }));
    await scrollTo(5 * ROW);

    await waitFor(() => expect(rows.map((id) => isRead(server, id))).toEqual([true, true, true, true, true]), SENT);
  });

  describe("after the annotations were open", () => {
    /** Opens Security, goes to the annotations, and comes back to Security. */
    async function viaAnnotations(server: TestServer) {
      const { user } = await open(server);
      await user.click(within(nav()).getByRole("link", { name: /^注釈/ }));
      await screen.findByRole("region", { name: "注釈の一覧" });
      expect(document.querySelector("[data-scroll-read-room]")).toBeNull();
      await user.click(within(nav()).getByRole("link", { name: /^Security/ }));
      await within(list()).findByRole("link", { name: /Story 1(?!\d)/ });
      await scrollTo(0);
      return user;
    }

    it("marks read nothing while the annotations are shown", async () => {
      turnOn();
      const { server, rows } = seeded();
      const { user } = await open(server);

      await user.click(within(nav()).getByRole("link", { name: /^注釈/ }));
      const annotations = await screen.findByRole("region", { name: "注釈の一覧" });
      fireEvent.scroll(annotations);
      await new Promise((resolve) => setTimeout(resolve, 1200));

      expect(document.querySelector("[data-scroll-read-room]")).toBeNull();
      expect(rows.map((id) => isRead(server, id))).toEqual(rows.map(() => false));
    });

    it("marks read again the rows scrolled past in the list come back to", async () => {
      turnOn();
      const { server, rows } = seeded();
      await viaAnnotations(server);

      await scrollTo(3 * ROW);

      await waitFor(() => expect(rows.slice(0, 3).map((id) => isRead(server, id))).toEqual([true, true, true]), SENT);
      expect(isRead(server, rows[3]!)).toBe(false);
    });

    it("puts room as tall as the list below a list opened from the annotations", async () => {
      turnOn();
      const { server, rows } = seeded();
      layOut();
      const { user } = renderApp({ server, route: "/annotations" });
      await screen.findByRole("region", { name: "注釈の一覧" });
      await user.click(await within(nav()).findByRole("link", { name: /^Security/ }));
      await within(list()).findByRole("link", { name: /Story 1(?!\d)/ });
      await scrollTo(0);

      await waitFor(() => expect(pane().querySelector("[data-scroll-read-room]")).toHaveStyle({ height: `${VIEW}px` }));
      await scrollTo(ROW);
      await waitFor(() => expect(isRead(server, rows[0]!)).toBe(true), SENT);
    });

    it("keeps room as tall as the list below the list come back to", async () => {
      turnOn();
      const { server } = seeded();
      await viaAnnotations(server);

      await waitFor(() => expect(pane().querySelector("[data-scroll-read-room]")).toHaveStyle({ height: `${VIEW}px` }));
    });
  });

  describe("an article put back to unread", () => {
    async function putBack(server: TestServer, title: RegExp) {
      const { user } = renderApp({ server, route: "/c/security" });
      await within(list()).findByRole("link", { name: /Story 1(?!\d)/ });
      layOut();
      await scrollTo(0);
      await scrollTo(ROW);
      await waitFor(() => expect(row(title)).toHaveAttribute("data-read", "true"));
      await user.click(row(title).querySelector("a")!);
      await screen.findByRole("article", { name: "記事" });
      await user.keyboard("m");
      await waitFor(() => expect(row(title)).toHaveAttribute("data-read", "false"));
      return user;
    }

    it("stays unread when the list is scrolled past it again", async () => {
      turnOn();
      const { server, rows } = seeded();
      await putBack(server, /Story 6/);

      await scrollTo(0);
      await scrollTo(2 * ROW);

      await waitFor(() => expect(isRead(server, rows[1]!)).toBe(true), SENT);
      expect(isRead(server, rows[0]!)).toBe(false);
      expect(row(/Story 6/)).toHaveAttribute("data-read", "false");
    });

    it("is read again by scrolling once the list is refreshed", async () => {
      turnOn();
      const { server, rows } = seeded();
      const user = await putBack(server, /Story 6/);

      await user.click(screen.getByRole("button", { name: "読み直す" }));
      await waitFor(() => expect(row(/Story 6/)).toHaveAttribute("data-read", "false"));
      await scrollTo(0);
      await scrollTo(ROW);

      await waitFor(() => expect(isRead(server, rows[0]!)).toBe(true), SENT);
    });

    it("is read again by scrolling after another entry was open", async () => {
      turnOn();
      const { server, rows } = seeded();
      const user = await putBack(server, /Story 6/);

      await user.click(within(nav()).getByRole("link", { name: /^Tools/ }));
      await within(list()).findByRole("link", { name: /Tool news/ });
      await user.click(within(nav()).getByRole("link", { name: /^Security/ }));
      await within(list()).findByRole("link", { name: /Story 6/ });
      await scrollTo(0);
      await scrollTo(ROW);

      await waitFor(() => expect(isRead(server, rows[0]!)).toBe(true), SENT);
    });
  });

  it("marks nothing read when the list is put back where it was on a narrow screen", async () => {
    turnOn();
    const { server, security, rows } = seeded();
    layOut();
    const { user } = renderApp({ server, route: "/c/security", width: 390 });
    await within(list()).findByRole("link", { name: /Story 1(?!\d)/ });
    await scrollTo(0);
    await scrollTo(2 * ROW);
    await waitFor(() => expect(rows.slice(0, 2).map((id) => isRead(server, id))).toEqual([true, true]), SENT);

    await user.click(within(list()).getByRole("link", { name: /Story 3/ }));
    await screen.findByRole("heading", { level: 2, name: "Story 3" });
    // Two articles arrive while the reader is in the article, and come in above the place the list was left at.
    const fresh = articles(server, security.id, [{ title: "Fresh one" }, { title: "Fresh two" }]);
    await user.keyboard("r");
    await new Promise((resolve) => setTimeout(resolve, 200));
    await user.click(screen.getByRole("link", { name: "一覧へ戻る" }));
    await within(list()).findByRole("link", { name: /Fresh two/ });

    expect(pane().scrollTop).toBe(2 * ROW);
    // The scroll event a browser sends for the place put back; jsdom sends none by itself.
    await scrollTo(2 * ROW);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(fresh.map((id) => isRead(server, id))).toEqual([false, false]);
    expect(row(/Fresh two/)).toHaveAttribute("data-read", "false");
  });

  it("does not mark read in the recently read articles what was put back to unread there", async () => {
    turnOn();
    const { server, rows } = seeded(3);
    for (const id of rows) setArticleFlags(server.db, id, { isRead: true }, at(server));
    const { user } = renderApp({ server, route: "/recently-read" });
    await within(list()).findByRole("link", { name: /Story 1(?!\d)/ });
    layOut();
    await scrollTo(0);
    await user.click(row(/Story 3/).querySelector("a")!);
    await user.click(await (await actions()).findByRole("button", { name: "未読に戻す" }));
    await waitFor(() => expect(isRead(server, rows[0]!)).toBe(false));

    await scrollTo(3 * ROW);
    await new Promise((resolve) => setTimeout(resolve, 1200));

    expect(isRead(server, rows[0]!)).toBe(false);
    expect(pane().querySelector("[data-scroll-read-room]")).toBeNull();
  });

  it("does not mark read the events scrolled past", async () => {
    turnOn();
    const server = makeServer("2026-03-10T12:00:00.000Z");
    const meetups = server.category("Meetups", "event");
    const events = [1, 2, 3].map((day) =>
      server.article(meetups.id, {
        title: `Meetup ${day}`,
        kind: "event",
        event: {
          key: `meetup-${day}`,
          startsAt: `2026-04-0${day}T10:00:00.000Z`,
          endsAt: `2026-04-0${day}T12:00:00.000Z`,
          venue: null,
          fee: null,
          registration: "unknown",
        },
      }),
    );
    renderApp({ server, route: "/c/meetups" });
    const eventList = await screen.findByRole("region", { name: "イベントの一覧" });
    await within(eventList).findByRole("link", { name: /Meetup 3/ });
    layOut();
    const scroller = eventList.querySelector<HTMLElement>("[data-list-scroll]")!;
    await scrollTo(0, scroller);

    await scrollTo(3 * ROW, scroller);
    await new Promise((resolve) => setTimeout(resolve, 1200));

    expect(events.map((id) => isRead(server, id))).toEqual([false, false, false]);
  });

  it("sends at once what went past when another entry is chosen", async () => {
    turnOn();
    const { server, rows } = seeded();
    const { user } = await open(server);
    await waitFor(() => expect(count(/^Security/)).toHaveTextContent("6"));

    await scrollTo(2 * ROW);
    await user.click(within(nav()).getByRole("link", { name: /^Tools/ }));

    await waitFor(() => expect(rows.slice(0, 2).map((id) => isRead(server, id))).toEqual([true, true]), { timeout: 500 });
    await waitFor(() => expect(count(/^Security/)).toHaveTextContent("4"));
  });

  it("shows the rows unread again when the server cannot be reached, and reads them when asked to try again", async () => {
    turnOn();
    const { server, rows } = seeded();
    let offline = false;
    const { user } = renderApp({ server, route: "/c/security", offline: () => offline });
    await within(list()).findByRole("link", { name: /Story 1(?!\d)/ });
    layOut();
    await scrollTo(0);
    offline = true;

    await scrollTo(3 * ROW);
    expect(row(/Story 4/)).toHaveAttribute("data-read", "true");

    const status = await screen.findByRole("status", {}, SENT);
    expect(status).toHaveTextContent("スクロールした記事を既読にできませんでした");
    expect(row(/Story 6/)).toHaveAttribute("data-read", "false");
    expect(row(/Story 4/)).toHaveAttribute("data-read", "false");
    offline = false;
    await user.click(within(status).getByRole("button", { name: "もう一度試す" }));

    await waitFor(() => expect(rows.slice(0, 3).map((id) => isRead(server, id))).toEqual([true, true, true]));
    expect(row(/Story 4/)).toHaveAttribute("data-read", "true");
  });
});

describe("recording that an article was opened", () => {
  /** Counts the requests that record an opening; `fail` makes them answer with a server error. */
  function watchOpens(server: TestServer, options: { fail?: boolean } = {}) {
    const opens: string[] = [];
    const original = server.app.request.bind(server.app);
    server.app.request = ((input: string, init?: RequestInit) => {
      if (/\/articles\/\d+\/open$/.test(String(input))) {
        opens.push(String(input));
        if (options.fail) return Promise.resolve(new Response(JSON.stringify({ error: { code: "internal", message: "boom" } }), { status: 500 }));
      }
      return original(input, init);
    }) as typeof server.app.request;
    onTestFinished(() => {
      server.app.request = original;
    });
    return opens;
  }

  it("records an article chosen in the list once, also when it is opened again", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const [first, second] = articles(server, category.id, [{ title: "First" }, { title: "Second" }]);
    const opens = watchOpens(server);
    const { user } = renderApp({ server, route: "/c/security" });

    await user.click(await screen.findByRole("link", { name: /First/ }));
    await waitFor(() => expect(getArticle(server.db, first!).openedAt).toBe(server.clock().toISOString()));
    expect(getArticle(server.db, first!).isRead).toBe(true);

    await user.click(screen.getByRole("link", { name: /Second/ }));
    await waitFor(() => expect(getArticle(server.db, second!).openedAt).not.toBeNull());
    await user.click(screen.getByRole("link", { name: /First/ }));
    await screen.findByRole("heading", { level: 2, name: "First" });
    await waitFor(() => expect(getArticle(server.db, first!).isRead).toBe(true));
    expect(opens.filter((path) => path.endsWith(`/articles/${first}/open`))).toHaveLength(1);
  });

  it("records the next article that j moves to", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const [older, newer] = articles(server, category.id, [{ title: "Older" }, { title: "Newer" }]);
    const { user } = renderApp({ server, route: "/c/security" });
    await screen.findByRole("link", { name: /Newer/ });

    await user.keyboard("j");
    expect(await screen.findByRole("heading", { level: 2, name: "Newer" })).toBeInTheDocument();
    await user.keyboard("j");
    expect(await screen.findByRole("heading", { level: 2, name: "Older" })).toBeInTheDocument();
    await waitFor(() => expect([newer, older].map((id) => getArticle(server.db, id!).openedAt === null)).toEqual([false, false]));
  });

  it("records an article read by mark all as read once it is opened from the recently read articles", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const [id] = articles(server, category.id, [{ title: "Read in bulk" }]);
    markArticlesRead(server.db, { categoryId: category.id, before: server.clock().toISOString() }, server.clock().toISOString());
    const { user } = renderApp({ server });

    await user.click(await within(nav()).findByRole("link", { name: "最近読んだ記事" }));
    await user.click(await screen.findByRole("link", { name: /Read in bulk/ }));

    expect(await screen.findByRole("heading", { level: 2, name: "Read in bulk" })).toBeInTheDocument();
    await waitFor(() => expect(getArticle(server.db, id!).openedAt).not.toBeNull());
  });

  it("records nothing when the list is marked read without opening an article", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const ids = articles(server, category.id, [{ title: "One" }, { title: "Two" }, { title: "Three" }]);
    const opens = watchOpens(server);
    const { user } = renderApp({ server, route: "/c/security" });
    await screen.findByRole("link", { name: /Three/ });

    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));

    await waitFor(() => expect(ids.map((id) => getArticle(server.db, id).isRead)).toEqual([true, true, true]));
    expect(ids.map((id) => getArticle(server.db, id).openedAt)).toEqual([null, null, null]);
    expect(opens).toEqual([]);
  });

  it("shows the article and marks it read without a word about it when the record fails", async () => {
    const server = makeServer();
    const category = server.category("Security");
    const [id] = articles(server, category.id, [{ title: "First", body: "The body of the first." }]);
    const opens = watchOpens(server, { fail: true });
    const { user } = renderApp({ server, route: "/c/security" });

    await user.click(await screen.findByRole("link", { name: /First/ }));

    expect(await within(article()).findByText("The body of the first.")).toBeInTheDocument();
    await waitFor(() => expect(getArticle(server.db, id!).isRead).toBe(true));
    await waitFor(() => expect(opens).toHaveLength(1));
    expect(getArticle(server.db, id!).openedAt).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("a list whose category or feed could not be loaded", () => {
  it("says that the categories could not be loaded, not that it is loading, and loads the list on a retry", async () => {
    const server = makeServer();
    server.article(server.category("Security").id, { title: "Story" });
    const failing = failPaths(server, ["categories"]);
    const { user } = renderApp({ server, route: "/c/security" });

    const alert = await within(list()).findByRole("alert");
    expect(within(list()).queryByText("読み込み中…")).not.toBeInTheDocument();

    failing.clear();
    await user.click(within(alert).getByRole("button", { name: "もう一度試す" }));
    expect(await within(list()).findByRole("link", { name: /Story/ })).toBeInTheDocument();
    expect(within(list()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says that the feeds could not be loaded on the list of a feed", async () => {
    const server = makeServer();
    const feed = insertFeed(server.db, { url: "https://x.example.org/feed.xml", title: "X", categoryId: null }, server.clock);
    failPaths(server, ["feeds"]);
    renderApp({ server, route: `/f/${feed.id}` });

    expect(await within(list()).findByRole("alert")).toBeInTheDocument();
    expect(within(list()).queryByText("読み込み中…")).not.toBeInTheDocument();
  });

  it("asks for the categories again on r when they failed", async () => {
    const server = makeServer();
    server.article(server.category("Security").id, { title: "Story" });
    const failing = failPaths(server, ["categories"]);
    const { user } = renderApp({ server, route: "/c/security" });
    await within(list()).findByRole("alert");

    failing.clear();
    await user.keyboard("r");

    expect(await within(list()).findByRole("link", { name: /Story/ })).toBeInTheDocument();
    expect(within(nav()).getByRole("link", { name: /Security/ })).toBeInTheDocument();
  });

  it("does not ask for the categories or the feeds again on r when they arrived", async () => {
    const server = makeServer();
    server.article(server.category("Security").id, { title: "Story" });
    const { user, requests } = renderApp({ server, route: "/c/security" });
    await within(list()).findByRole("link", { name: /Story/ });
    const asked = () => requests.filter((request) => /^GET \S*\/api\/v1\/(categories|feeds)$/.test(request)).length;
    const before = asked();

    await user.keyboard("r");
    expect(await screen.findByText("新しい記事はありませんでした", { selector: '[role="status"] > span' })).toBeInTheDocument();

    expect(asked()).toBe(before);
  });
});
