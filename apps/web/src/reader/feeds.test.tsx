import {
  getArticle,
  insertFeed,
  listListViews,
  recordFeedIcon,
  recordFetchFailure,
  recordFetchSuccess,
  saveAutoSummary,
  saveTranslatedTitle,
  setArticleFlags,
  updateFeed,
  updateListView,
} from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { relayPath } from "@smarternews/server/testing";
import { chooseView, gate, makeServer, renderApp, switchView, viewItems, type TestServer } from "../testing/harness.tsx";
import { Markdown } from "./Markdown.tsx";

const nav = () => screen.getByRole("navigation", { name: "項目" });
const list = () => screen.getByRole("region", { name: "記事の一覧" });
const article = () => screen.getByRole("article", { name: "記事" });
/** The article pane, once the article has arrived. */
const opened = () => screen.findByRole("article", { name: "記事" });
const rowTitles = () => within(list()).queryAllByRole("listitem").map((item) => item.querySelector("[data-title]")?.textContent);
const row = (title: RegExp) => within(list()).getByRole("link", { name: title }).closest("li")!;
/** The entries of the navigation as "label count", as shown, in order, without the two management links. */
const navLines = () =>
  within(nav())
    .getAllByRole("link")
    .map((link) =>
      link
        .textContent!.replace(/、(未読|スター)\d+件/, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((text) => text !== "設定" && text !== "実行履歴");

const at = (minutes: number) => new Date(Date.parse("2026-03-01T10:00:00.000Z") + minutes * 60_000).toISOString();

function feedOf(server: TestServer, title: string, categoryId: number | null = null) {
  return insertFeed(server.db, { url: `https://${title.toLowerCase().replace(/\W+/g, "-")}.example.org/feed.xml`, title, categoryId }, server.clock);
}

/**
 * Tools holds one generated article and two feeds; Cars holds only a generated article; one feed has no
 * category. Times run from "Old post" to "Generated", the newest.
 */
function seeded() {
  const server = makeServer();
  const tools = server.category("Tools");
  const cars = server.category("Cars");
  const blog = feedOf(server, "Blog", tools.id);
  const releases = feedOf(server, "Releases", tools.id);
  const loose = feedOf(server, "Loose", null);
  const oldPost = seedFeedArticle(server.db, blog.id, { title: "Old post", at: at(0), body: "Old words." });
  const newPost = seedFeedArticle(server.db, blog.id, { title: "New post", at: at(60), body: "New words.", author: "Kim Author", url: "https://blog.example.org/new" });
  const release = seedFeedArticle(server.db, releases.id, { title: "Release 2", at: at(30) });
  const stray = seedFeedArticle(server.db, loose.id, { title: "Stray", at: at(10) });
  const generated = server.article(tools.id, { title: "Generated", importance: 5 });
  const carNews = server.article(cars.id, { title: "Car news" });
  // The list is read a moment after the last article is stored, as it is on a server: marking it all covers them all.
  server.clock.advance(1);
  return { server, tools, cars, blog, releases, loose, oldPost, newPost, release, stray, generated, carNews };
}

describe("the icons of feeds in the navigation", () => {
  const ICON = "https://blog.example.org/favicon.ico";
  const frameOf = (name: RegExp) => within(nav()).getByRole("link", { name }).querySelector("[data-feed-icon]");

  it("stand before the name of a feed through the relay, and leave an empty frame for a feed without one", async () => {
    const { server, blog } = seeded();
    recordFeedIcon(server.db, blog.id, { iconUrl: ICON, checkedAt: at(0) });
    renderApp({ server });
    await within(nav()).findByRole("link", { name: /Blog/ });

    const image = await waitFor(() => {
      const found = frameOf(/Blog/)?.querySelector("img");
      expect(found).toBeTruthy();
      return found!;
    });
    expect(image.getAttribute("src")).toBe(relayPath(ICON));
    expect(image).toHaveAttribute("alt", "");
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    // The frame comes first, so the names of feeds with and without an icon start at one place.
    expect(within(nav()).getByRole("link", { name: /Blog/ }).firstElementChild).toBe(frameOf(/Blog/));
    expect(frameOf(/Releases/)).toBeEmptyDOMElement();
    // Read out as before: the name and the count, nothing of the picture.
    expect(navLines()).toContain("Blog2");
  });

  it("leave an empty frame before AI生成 below a category too, so that every name below it starts at one place", async () => {
    const { server } = seeded();
    renderApp({ server });
    await within(nav()).findByRole("link", { name: /Blog/ });

    const generated = within(nav()).getAllByRole("link", { name: /^AI生成/ });
    // The view at the top has no frame; the entry below Tools, which has feeds beside it, has one, and nothing in it.
    expect(generated.map((link) => link.querySelector("[data-feed-icon]") !== null)).toEqual([false, true]);
    expect(generated[1]!.querySelector("[data-feed-icon]")).toBeEmptyDOMElement();
    expect(generated[1]!.closest("li")).toHaveClass("nav-child");
  });

  it("are left out of the categories and the views, and out of the rows of the list", async () => {
    const { server, blog } = seeded();
    recordFeedIcon(server.db, blog.id, { iconUrl: ICON, checkedAt: at(0) });
    renderApp({ server, route: `/f/${blog.id}` });
    await within(list()).findByRole("link", { name: /New post/ });
    expect(frameOf(/Tools/)).toBeNull();
    expect(frameOf(/^未読/)).toBeNull();
    expect(list().querySelector("img")).toBeNull();
  });

  it("leave the frame empty when the picture cannot be loaded", async () => {
    const { server, blog } = seeded();
    recordFeedIcon(server.db, blog.id, { iconUrl: ICON, checkedAt: at(0) });
    renderApp({ server });
    const image = await waitFor(() => {
      const found = frameOf(/Blog/)?.querySelector("img");
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.error(image);
    expect(frameOf(/Blog/)).toBeEmptyDOMElement();
  });
});

describe("the entries of the navigation", () => {
  it("lists the generated articles and the feeds below a category that has feeds, with unread counts", async () => {
    const { server } = seeded();
    renderApp({ server });
    await within(nav()).findByRole("link", { name: /Blog/ });
    await waitFor(() =>
      expect(navLines()).toEqual(["未読6", "すべて", "スター", "AI生成2", "購読フィード4", "更新の少ないフィード4", "最近読んだ記事", "注釈", "ダイジェスト", "Tools4", "AI生成1", "Blog2", "Releases1", "Cars1", "未分類1", "Loose1"]),
    );
  });

  it("puts nothing below a category without feeds, and has no 未分類 without loose feeds", async () => {
    const server = makeServer();
    const tools = server.category("Tools");
    server.article(tools.id);
    renderApp({ server });
    await within(nav()).findByRole("link", { name: /Tools/ });
    await waitFor(() => expect(navLines()).toEqual(["未読1", "すべて", "スター", "AI生成1", "購読フィード", "最近読んだ記事", "注釈", "ダイジェスト", "Tools1"]));
    expect(within(nav()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("folds the entries below a category, keeps the category's count, and remembers it", async () => {
    const { server } = seeded();
    const first = renderApp({ server });
    const fold = await within(nav()).findByRole("button", { name: "Toolsの下の項目" });
    expect(fold).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(fold.getAttribute("aria-controls")!)).toContainElement(within(nav()).getByRole("link", { name: /Blog/ }));

    await first.user.click(fold);

    expect(within(nav()).queryByRole("link", { name: /Blog/ })).not.toBeInTheDocument();
    expect(within(nav()).getByRole("link", { name: /^Tools/ })).toHaveTextContent("4");
    expect(within(nav()).getByRole("link", { name: /Loose/ })).toBeInTheDocument();
    expect(within(nav()).getByRole("button", { name: "Toolsの下の項目" })).toHaveAttribute("aria-expanded", "false");

    first.unmount();
    renderApp({ server });
    await within(nav()).findByRole("link", { name: /^Tools/ });
    expect(within(nav()).queryByRole("link", { name: /Blog/ })).not.toBeInTheDocument();
  });

  it("folds and unfolds with the keyboard", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server });
    const fold = await within(nav()).findByRole("button", { name: "Toolsの下の項目" });
    fold.focus();
    await user.keyboard("{Enter}");
    expect(within(nav()).queryByRole("link", { name: /Blog/ })).not.toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(within(nav()).getByRole("link", { name: /Blog/ })).toBeInTheDocument();
  });

  it("is a list of lists, so that what is below a category is below it for a screen reader too", async () => {
    const { server } = seeded();
    renderApp({ server });
    const blog = await within(nav()).findByRole("link", { name: /Blog/ });
    const group = blog.closest("ul")!;
    expect(group.closest("li")).toContainElement(within(nav()).getByRole("link", { name: /^Tools/ }));
    expect(within(group).getAllByRole("listitem")).toHaveLength(3);
  });

  it("shows on a folded category that the open list is inside it", async () => {
    const { server, blog } = seeded();
    const { user } = renderApp({ server, route: `/f/${blog.id}` });
    const tools = await within(nav()).findByRole("link", { name: /^Tools/ });
    expect(tools).not.toHaveClass("bg-selected");

    await user.click(within(nav()).getByRole("button", { name: "Toolsの下の項目" }));

    expect(within(nav()).getByRole("link", { name: /^Tools/ })).toHaveClass("bg-selected");
  });

  it("marks only the entry that is open as current", async () => {
    const { server, blog } = seeded();
    renderApp({ server, route: `/f/${blog.id}` });
    const current = await waitFor(() => {
      const links = within(nav()).getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
      expect(links).toHaveLength(1);
      return links[0]!;
    });
    expect(current).toHaveTextContent("Blog");
  });
});

describe("the list an entry opens", () => {
  it("mixes the generated articles and the feed articles of a category, newest first", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server });
    await user.click(await within(nav()).findByRole("link", { name: /^Tools/ }));
    await screen.findByRole("heading", { level: 1, name: "Tools" });
    await waitFor(() => expect(rowTitles()).toEqual(["Generated", "New post", "Release 2", "Old post"]));
  });

  it("shows only the unread articles of the feed that is chosen", async () => {
    const { server, oldPost } = seeded();
    setArticleFlags(server.db, oldPost, { isRead: true }, server.clock().toISOString());
    const { user, path } = renderApp({ server });
    await user.click(await within(nav()).findByRole("link", { name: /Blog/ }));
    await screen.findByRole("heading", { level: 1, name: "Blog" });
    await waitFor(() => expect(rowTitles()).toEqual(["New post"]));
    expect(path()).toMatch(/^\/f\/\d+$/);

    await switchView(user, "既読も表示");
    await waitFor(() => expect(rowTitles()).toEqual(["New post", "Old post"]));
  });

  it("shows only generated articles of every category under the top AI生成", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server });
    await user.click((await within(nav()).findAllByRole("link", { name: /^AI生成/ }))[0]!);
    await screen.findByRole("heading", { level: 1, name: "AI生成" });
    await waitFor(() => expect(rowTitles()).toEqual(["Car news", "Generated"]));
  });

  it("shows only the feed articles of every feed, in a category or in none, under the top 購読フィード", async () => {
    const { server, oldPost } = seeded();
    setArticleFlags(server.db, oldPost, { isRead: true }, server.clock().toISOString());
    const { user, path } = renderApp({ server });
    await user.click(await within(nav()).findByRole("link", { name: /^購読フィード/ }));
    await screen.findByRole("heading", { level: 1, name: "購読フィード" });
    expect(path()).toBe("/feeds");
    await waitFor(() => expect(rowTitles()).toEqual(["New post", "Release 2", "Stray"]));
    expect(within(nav()).getByRole("link", { name: /^購読フィード/ })).toHaveAttribute("aria-current", "page");

    await switchView(user, "既読も表示");
    await waitFor(() => expect(rowTitles()).toEqual(["New post", "Release 2", "Stray", "Old post"]));
  });

  it("offers the order of 購読フィード and keeps it, but no importance toggle: feed articles have no importance", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server, route: "/feeds" });
    await waitFor(() => expect(rowTitles()).toEqual(["New post", "Release 2", "Stray", "Old post"]));
    expect(viewItems()).not.toContain("重要度4以上だけ");

    await chooseView(user, "並び順", "古い順");

    await waitFor(() => expect(rowTitles()).toEqual(["Old post", "Stray", "Release 2", "New post"]));
    await waitFor(() => expect(listListViews(server.db).items).toEqual([{ key: "feeds", sort: "oldest", format: "standard" }]));
  });

  it("shows 購読フィード at the top without a number when no feed is subscribed", async () => {
    const server = makeServer();
    server.article(server.category("Tools").id);
    const { user } = renderApp({ server });
    const entry = await within(nav()).findByRole("link", { name: /^購読フィード/ });
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("未読1"));
    expect(entry).toHaveTextContent(/^購読フィード$/);

    await user.click(entry);
    await screen.findByRole("heading", { level: 1, name: "購読フィード" });
    expect(await within(list()).findByText("ここに出す記事はありません。既読も表示すると、読んだ記事を確かめられます。")).toBeInTheDocument();
  });

  it("shows only the generated articles of the category under its AI生成", async () => {
    const { server } = seeded();
    const { user, path } = renderApp({ server });
    await within(nav()).findByRole("link", { name: /Blog/ });
    await user.click(within(nav()).getAllByRole("link", { name: /^AI生成/ })[1]!);
    await screen.findByRole("heading", { level: 1, name: "ToolsのAI生成" });
    await waitFor(() => expect(rowTitles()).toEqual(["Generated"]));
    expect(path()).toBe("/c/tools/generated");
  });

  it("shows the articles of the feeds without a category under 未分類", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server });
    await user.click(await within(nav()).findByRole("link", { name: /未分類/ }));
    await screen.findByRole("heading", { level: 1, name: "未分類" });
    await waitFor(() => expect(rowTitles()).toEqual(["Stray"]));
  });

  it("opens the same list and article again after a reload", async () => {
    const { server, blog, newPost } = seeded();
    renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    expect(await within(await opened()).findByRole("heading", { level: 2, name: "New post" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Blog" })).toBeInTheDocument();
  });

  it("keeps an article opened directly in the unread list of a category, read before the categories and the list arrive", async () => {
    const { server, newPost } = seeded();
    const held = gate();
    renderApp({
      server,
      route: `/c/tools/${newPost}`,
      hold: (request) => (request === "GET /api/v1/categories" || request.startsWith("GET /api/v1/articles?") ? held.wait : undefined),
    });
    expect(await within(await opened()).findByRole("heading", { level: 2, name: "New post" })).toBeInTheDocument();
    await waitFor(() => expect(getArticle(server.db, newPost).isRead).toBe(true));

    await act(async () => held.open());

    await waitFor(() => expect(rowTitles()).toEqual(["Generated", "New post", "Release 2", "Old post"]));
    expect(row(/New post/)).toHaveAttribute("data-read", "true");
  });

  it("keeps an article opened directly in the unread list of a feed, read before the feeds and the list arrive", async () => {
    const { server, blog, oldPost } = seeded();
    const held = gate();
    renderApp({
      server,
      route: `/f/${blog.id}/${oldPost}`,
      hold: (request) => (request === "GET /api/v1/feeds" || request.startsWith("GET /api/v1/articles?") ? held.wait : undefined),
    });
    expect(await within(await opened()).findByRole("heading", { level: 2, name: "Old post" })).toBeInTheDocument();
    await waitFor(() => expect(getArticle(server.db, oldPost).isRead).toBe(true));

    await act(async () => held.open());

    await waitFor(() => expect(rowTitles()).toEqual(["New post", "Old post"]));
    expect(row(/Old post/)).toHaveAttribute("data-read", "true");
  });

  it("says so when the feed does not exist", async () => {
    const { server } = seeded();
    renderApp({ server, route: "/f/999" });
    expect(await screen.findByText("この購読フィードはありません。")).toBeInTheDocument();
  });

  it("does not offer the importance filter where there are only feed articles", async () => {
    const { server, blog } = seeded();
    renderApp({ server, route: `/f/${blog.id}` });
    await screen.findByRole("heading", { level: 1, name: "Blog" });
    expect(viewItems()).not.toContain("重要度4以上だけ");
  });

  it("leaves feed articles out when only importance four and up is asked for", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server, route: "/c/tools" });
    await screen.findByRole("link", { name: /New post/ });
    await switchView(user, "重要度4以上だけ");
    await waitFor(() => expect(rowTitles()).toEqual(["Generated"]));
  });
});

describe("a feed article in the list", () => {
  it("shows the headline, the start of the content, the feed's name and the time, and no importance or source count", async () => {
    const { server } = seeded();
    renderApp({ server, route: "/c/tools" });
    await screen.findByRole("link", { name: /New post/ });
    const line = row(/New post/);
    expect(line).toHaveTextContent("New words.");
    expect(line).toHaveTextContent("Blog");
    expect(line).toHaveTextContent("11:00");
    expect(line).not.toHaveTextContent("出典");
    expect(line).not.toHaveAttribute("data-importance");
    // The generated article beside it keeps both.
    expect(row(/Generated/)).toHaveTextContent("出典1件");
    expect(row(/Generated/)).toHaveAttribute("data-importance", "5");
  });
});

describe("the name of the source in a row", () => {
  it("is left out of the list of one feed, where every row would say the name the list has", async () => {
    const { server, blog } = seeded();
    renderApp({ server, route: `/f/${blog.id}` });
    await screen.findByRole("link", { name: /New post/ });
    expect(screen.getByRole("heading", { level: 1, name: "Blog" })).toBeInTheDocument();
    expect(row(/New post/)).not.toHaveTextContent("Blog");
    expect(row(/New post/)).toHaveTextContent("11:00");
  });

  it("is left out of the generated articles of one category, and kept where the list has several sources", async () => {
    const { server, tools } = seeded();
    const { user } = renderApp({ server, route: `/c/tools/generated` });
    await screen.findByRole("link", { name: /Generated/ });
    expect(row(/Generated/)).not.toHaveTextContent("Tools");
    expect(row(/Generated/)).toHaveTextContent("出典1件");

    await user.click(within(nav()).getByRole("link", { name: /^Tools/ }));
    await screen.findByRole("link", { name: /New post/ });
    expect(row(/Generated/)).toHaveTextContent("Tools");
    expect(row(/New post/)).toHaveTextContent("Blog");
    void tools;
  });

  it("is left out of a row of titles only in the list of one feed, which leaves the title the width", async () => {
    const { server, blog } = seeded();
    updateListView(server.db, `feed-${blog.id}`, { format: "compact" });
    renderApp({ server, route: `/f/${blog.id}` });
    await screen.findByRole("link", { name: /New post/ });
    expect(row(/New post/)).toHaveAttribute("data-compact");
    expect(row(/New post/)).not.toHaveTextContent("Blog");
    expect(row(/New post/)).toHaveTextContent("11:00");
  });
});

describe("a feed article that is opened", () => {
  it("shows the headline, the feed, the author, when it was published, the content, and the way to its page first", async () => {
    const { server, blog, newPost } = seeded();
    renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    const pane = await opened();
    await within(pane).findByRole("heading", { level: 2, name: "New post" });
    expect(pane).toHaveTextContent("Blog");
    expect(pane).toHaveTextContent("Kim Author");
    expect(pane).toHaveTextContent("2026年3月1日 11:00 に公開");
    expect(pane).not.toHaveTextContent("重要度");
    const open = within(pane).getByRole("link", { name: "元のページを開く" });
    expect(open).toHaveAttribute("href", "https://blog.example.org/new");
    expect(open).toHaveAttribute("target", "_blank");
    const content = within(pane).getByText("New words.");
    expect(open.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is marked as read, and stays in the unread list until the list changes", async () => {
    const { server, blog, newPost } = seeded();
    const { user } = renderApp({ server, route: `/f/${blog.id}` });
    await user.click(await screen.findByRole("link", { name: /New post/ }));
    await within(await opened()).findByRole("heading", { level: 2, name: "New post" });
    await waitFor(() => expect(row(/New post/)).toHaveAttribute("data-read", "true"));
    expect(rowTitles()).toEqual(["New post", "Old post"]);
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /Blog/ })).toHaveTextContent("Blog、未読1件"));
    expect(newPost).toBeGreaterThan(0);
  });

  it("opens its page with the o key, and takes a star with s", async () => {
    const { server, blog, newPost } = seeded();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { user } = renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    await within(await opened()).findByRole("heading", { level: 2, name: "New post" });

    await user.keyboard("o");
    expect(open).toHaveBeenCalledWith("https://blog.example.org/new", "_blank", "noopener,noreferrer");

    await user.keyboard("s");
    expect(await within(await within(await opened()).findByRole("group", { name: "記事の操作" })).findByRole("button", { name: "スターを外す" })).toBeInTheDocument();
    open.mockRestore();
  });

  it("copies the link to its page with the headline it shows, the translated title when there is one", async () => {
    const { server, blog, newPost } = seeded();
    saveTranslatedTitle(server.db, newPost, { original: "New post", title: "新しい投稿", sourceLanguage: "en" });
    const { user } = renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    const pane = await opened();
    await within(pane).findByRole("heading", { level: 2, name: "新しい投稿" });

    await user.click(within(pane).getByRole("button", { name: "リンクをコピー" }));

    await screen.findByText("リンクをコピーしました", { selector: '[role="status"] > span' });
    expect(await navigator.clipboard.readText()).toBe("[新しい投稿](https://blog.example.org/new)");
  });
});

describe("images", () => {
  function withImage(body: string, origin: "feed" | "generated" = "feed") {
    const server = makeServer();
    const tools = server.category("Tools");
    const id =
      origin === "feed"
        ? seedFeedArticle(server.db, feedOf(server, "Blog", tools.id).id, { title: "Pictures", body })
        : server.article(tools.id, { title: "Pictures", body });
    return { server, route: `/c/tools/${id}` };
  }

  it("are shown in the content of a feed article through the server's relay, without sending where the reader comes from", async () => {
    renderApp(withImage("Before.\n\n![A chart](https://img.example.org/a.png)\n\nAfter."));
    const image = await within(await opened()).findByRole("img", { name: "A chart" });
    expect(image).toHaveAttribute("src", relayPath("https://img.example.org/a.png"));
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image).toHaveClass("article-image");
  });

  it("give way to their description when they cannot be loaded, and the words stay readable", async () => {
    renderApp(withImage("Before.\n\n![A chart](https://img.example.org/a.png)\n\nAfter."));
    const image = await within(await opened()).findByRole("img", { name: "A chart" });

    fireEvent.error(image);

    expect(within(article()).queryByRole("img")).not.toBeInTheDocument();
    expect(within(article()).getByText(/画像を表示できませんでした/)).toBeInTheDocument();
    expect(within(article()).getByText("A chart")).toBeInTheDocument();
    expect(within(article()).getByText("After.")).toBeInTheDocument();
  });

  it("without a description leave a word in their place when they cannot be loaded", async () => {
    renderApp(withImage("Before.\n\n![](https://img.example.org/a.png)\n\nAfter."));
    await within(await opened()).findByText("After.");

    fireEvent.error(article().querySelector("img")!);

    expect(article().querySelector("img")).toBeNull();
    expect(within(article()).getByText("画像を表示できませんでした")).toBeInTheDocument();
  });

  it("over plain HTTP are shown through the relay too", async () => {
    renderApp(withImage("Text.\n\n![Plain](http://img.example.org/b.png)"));
    const image = await within(await opened()).findByRole("img", { name: "Plain" });
    expect(image).toHaveAttribute("src", relayPath("http://img.example.org/b.png"));
  });

  it("are not loaded from anywhere but the relay", async () => {
    renderApp(withImage("Text.\n\n![Inline](data:image/png;base64,AAAA) ![Local](/elsewhere.png)"));
    await within(await opened()).findByText(/Text\./);
    expect(within(article()).queryByRole("img")).not.toBeInTheDocument();
    // Each description stands apart, so that it is no part of the text a highlight is found in.
    expect(within(article()).getByText("Inline")).toBeInTheDocument();
    expect(within(article()).getByText("Local")).toBeInTheDocument();
    // An address the API did not rewrite, such as one a model wrote in another form, stays a description.
    const direct = render(<Markdown text="![Direct](https://img.example.org/c.png)" images />);
    expect(direct.container.querySelector("img")).toBeNull();
    expect(direct.container).toHaveTextContent("Direct");
  });

  it("are never loaded in a generated article: only the description is shown", async () => {
    renderApp(withImage("Text.\n\n![Described](https://img.example.org/a.png)", "generated"));
    await within(await opened()).findByText("Text.");
    expect(within(article()).queryByRole("img")).not.toBeInTheDocument();
    expect(within(article()).getByText("Described")).toBeInTheDocument();
  });
});

describe("marking everything read", () => {
  it("marks only the articles of the feed that is open, and can be undone", async () => {
    const { server, blog } = seeded();
    const { user } = renderApp({ server, route: `/f/${blog.id}` });
    await screen.findByRole("link", { name: /New post/ });

    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));

    expect(await screen.findByText("2件を既読にしました")).toBeInTheDocument();
    await waitFor(() => expect(navLines()).toEqual(["未読4", "すべて", "スター", "AI生成2", "購読フィード2", "更新の少ないフィード2", "最近読んだ記事", "注釈", "ダイジェスト", "Tools2", "AI生成1", "Blog", "Releases1", "Cars1", "未分類1", "Loose1"]));

    await user.click(screen.getByRole("button", { name: "取り消す" }));
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /Blog/ })).toHaveTextContent("Blog、未読2件"));
  });

  it("marks only generated articles under the top AI生成", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server, route: "/generated" });
    await screen.findByRole("link", { name: /Car news/ });
    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));
    expect(await screen.findByText("2件を既読にしました")).toBeInTheDocument();
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /Blog/ })).toHaveTextContent("Blog、未読2件"));
  });

  it("marks only feed articles under the top 購読フィード", async () => {
    const { server } = seeded();
    const { user, path } = renderApp({ server, route: "/feeds" });
    await screen.findByRole("link", { name: /New post/ });
    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));
    expect(await screen.findByText("4件を既読にしました")).toBeInTheDocument();
    // The two generated articles stay unread.
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("未読2"));
    expect(within(nav()).getAllByRole("link", { name: /^AI生成/ })[0]).toHaveTextContent("AI生成、未読2件");
    expect(within(nav()).getByRole("link", { name: /^購読フィード/ })).toHaveTextContent(/^購読フィード$/);
    expect(path()).toBe("/feeds");
  });

  it("marks only the articles of feeds without a category under 未分類", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server, route: "/uncategorized" });
    await screen.findByRole("link", { name: /Stray/ });
    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));
    expect(await screen.findByText("1件を既読にしました")).toBeInTheDocument();
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^未読/ })).toHaveTextContent("未読5"));
  });
});

describe("a heading in the content of a feed article", () => {
  it("never outranks the headline of the article", async () => {
    const server = makeServer();
    const tools = server.category("Tools");
    const id = seedFeedArticle(server.db, feedOf(server, "Blog", tools.id).id, { title: "Post", body: "# Inside\n\nText." });
    renderApp({ server, route: `/c/tools/${id}` });
    expect(await within(await opened()).findByRole("heading", { level: 2, name: "Inside" })).toBeInTheDocument();
    expect(within(article()).queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });
});

describe("the summary of a feed article", () => {
  const NOTE = "元のページを読めなかったため、配信された内容だけをもとにしています。";
  const WAITING = "AIによる要約を作っています。";
  const summaryOf = (pane: HTMLElement) => within(pane).queryByRole("region", { name: "AIによる要約" });

  it("stands under its own heading before the content, after the way to the page", async () => {
    const { server, blog, newPost } = seeded();
    saveAutoSummary(server.db, newPost, { text: "The post in three lines.", source: "page", now: at(70) });
    renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    const pane = await opened();
    const content = await within(pane).findByText("New words.");

    const summary = summaryOf(pane)!;
    expect(within(summary).getByRole("heading", { level: 3, name: "AIによる要約" })).toBeInTheDocument();
    expect(summary).toHaveTextContent("The post in three lines.");
    expect(summary).not.toHaveTextContent(NOTE);
    expect(within(pane).getByRole("link", { name: "元のページを開く" }).compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(summary.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is not there for an article without one, and the content follows the way to the page as before", async () => {
    const { server, blog, newPost } = seeded();
    renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    const pane = await opened();
    await within(pane).findByText("New words.");
    expect(summaryOf(pane)).toBeNull();
    expect(pane).not.toHaveTextContent(WAITING);
    // Between the two, only the way to fetch the full content.
    const next = within(pane).getByRole("link", { name: "元のページを開く" }).parentElement!.nextElementSibling!;
    expect(within(next as HTMLElement).getByRole("button", { name: "全文を取得" })).toBeInTheDocument();
    // Then the note on the whole article, and the content.
    expect(within(next.nextElementSibling as HTMLElement).getByRole("button", { name: "メモを書く" })).toBeInTheDocument();
    expect(next.nextElementSibling!.nextElementSibling!.querySelector(".article-body")).toHaveTextContent("New words.");
  });

  it("says that the page could not be read when it was written from what the feed delivered", async () => {
    const { server, blog, newPost } = seeded();
    saveAutoSummary(server.db, newPost, { text: "Only the excerpt.", source: "feed", now: at(70) });
    renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    const pane = await opened();
    await within(pane).findByText("New words.");
    expect(summaryOf(pane)).toHaveTextContent(NOTE);
  });

  it("shows tags in it as the characters they are, and loads no image from it", async () => {
    const { server, blog, newPost } = seeded();
    const text = 'Before <script>window.hacked = true</script> <img src="https://img.example.org/x.png"> ![alt](https://img.example.org/y.png) after';
    saveAutoSummary(server.db, newPost, { text, source: "page", now: at(70) });
    renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    const pane = await opened();
    await within(pane).findByText("New words.");

    const summary = summaryOf(pane)!;
    expect(summary).toHaveTextContent("<script>window.hacked = true</script>");
    expect(summary.querySelector("script, img")).toBeNull();
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined();
  });

  it("says before the content that the summary is being made while the article waits for it", async () => {
    const { server, blog } = seeded();
    server.clock.advance(60_000);
    updateFeed(server.db, blog.id, { autoSummarize: true }, server.clock);
    server.clock.advance(60_000);
    const fresh = seedFeedArticle(server.db, blog.id, { title: "Fresh post", at: server.clock().toISOString(), body: "Fresh words." });
    renderApp({ server, route: `/f/${blog.id}/${fresh}` });
    const pane = await opened();
    const content = await within(pane).findByText("Fresh words.");

    const note = within(pane).getByRole("status");
    expect(note).toHaveTextContent(WAITING);
    expect(note.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(summaryOf(pane)).toBeNull();
  });

  /** A feed that summarises, and an article that arrived after that was switched on. */
  function waitingArticle(options: Parameters<typeof makeServer>[1] = {}) {
    const server = makeServer(undefined, options);
    const blog = feedOf(server, "Blog", null);
    server.clock.advance(60_000);
    updateFeed(server.db, blog.id, { autoSummarize: true }, server.clock);
    server.clock.advance(60_000);
    const fresh = seedFeedArticle(server.db, blog.id, { title: "Fresh post", at: server.clock().toISOString(), body: "Fresh words. ".repeat(30) });
    return { server, blog, fresh };
  }

  it("asks for the summary of the article it opens, and shows it within seconds although the article is read by then", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { server, blog, fresh } = waitingArticle({ summarize: () => ({ summary: "Asked for and written." }) });
      const { requests } = renderApp({ server, route: `/f/${blog.id}/${fresh}` });
      const pane = await opened();
      expect(await within(pane).findByRole("status")).toHaveTextContent(WAITING);
      await waitFor(() => expect(requests).toContain(`POST /api/v1/articles/${fresh}/summary`));
      await waitFor(() => expect(server.db.prepare("SELECT is_read FROM articles WHERE id = ?").get(fresh)).toEqual({ is_read: 1 }));
      await server.summarizer.idle();

      await vi.advanceTimersByTimeAsync(5_500);
      await waitFor(() => expect(summaryOf(pane)).toHaveTextContent("Asked for and written."));
      expect(pane).not.toHaveTextContent(WAITING);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says that the day has no summaries left instead of that one is being made", async () => {
    const { server, blog, fresh } = waitingArticle({ summariesPerDay: 0 });
    renderApp({ server, route: `/f/${blog.id}/${fresh}` });
    const pane = await opened();
    expect(await within(pane).findByText("今日の要約の上限に達しました。この記事の要約は、明日以降に作ります。")).toBeInTheDocument();
    expect(pane).not.toHaveTextContent(WAITING);
  });

  it("shows the summary on the article that stays open, once it has arrived", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { server, blog } = seeded();
      server.clock.advance(60_000);
      updateFeed(server.db, blog.id, { autoSummarize: true }, server.clock);
      server.clock.advance(60_000);
      const fresh = seedFeedArticle(server.db, blog.id, { title: "Fresh post", at: server.clock().toISOString(), body: "Fresh words." });
      renderApp({ server, route: `/f/${blog.id}/${fresh}` });
      const pane = await opened();
      expect(await within(pane).findByRole("status")).toHaveTextContent(WAITING);

      saveAutoSummary(server.db, fresh, { text: "It has arrived.", source: "page", now: server.clock().toISOString() });
      await vi.advanceTimersByTimeAsync(61_000);

      await waitFor(() => expect(summaryOf(pane)).toHaveTextContent("It has arrived."));
      expect(within(pane).queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not there for a generated article", async () => {
    const { server, tools, generated } = seeded();
    renderApp({ server, route: `/c/${tools.slug}/${generated}` });
    const pane = await opened();
    await within(pane).findByRole("heading", { level: 2, name: "Generated" });
    expect(summaryOf(pane)).toBeNull();
    expect(within(pane).queryByRole("status")).toBeNull();
  });
});

describe("an article that other feeds delivered too", () => {
  /** Blog keeps "Big news"; Releases delivered it too, recorded as its duplicate, next to two posts of its own. */
  function duplicated() {
    const s = seeded();
    const kept = seedFeedArticle(s.server.db, s.blog.id, { title: "Big news", at: at(90), url: "https://news.example.org/big" });
    const copy = seedFeedArticle(s.server.db, s.releases.id, { title: "Big news (Releases)", at: at(95), duplicateOf: kept });
    seedFeedArticle(s.server.db, s.releases.id, { title: "Release 3", at: at(40) });
    return { ...s, kept, copy };
  }

  it("is listed with its own feed, which counts it", async () => {
    const { server, releases } = duplicated();
    renderApp({ server, route: `/f/${releases.id}` });
    await within(list()).findByRole("link", { name: /Big news \(Releases\)/ });
    expect(rowTitles()).toEqual(["Big news (Releases)", "Release 3", "Release 2"]);
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /Releases/ })).toHaveTextContent("Releases、未読3件"));
  });

  it("opens the copy in the list of the other feed when its name is chosen", async () => {
    const { server, blog, releases, kept, copy } = duplicated();
    const { user, path } = renderApp({ server, route: `/f/${blog.id}/${kept}` });
    const others = await within(await opened()).findByRole("region", { name: "ほかに配信した購読フィード" });

    await user.click(within(others).getByRole("link", { name: "Releases" }));

    await within(await opened()).findByRole("heading", { level: 2, name: "Big news (Releases)" });
    expect(path()).toBe(`/f/${releases.id}/${copy}?read=1`);
    expect(within(nav()).getByRole("link", { name: /Releases/ })).toHaveAttribute("aria-current", "page");
    // The copy was marked read with the kept article, so the list includes read articles to show it.
    await waitFor(() => expect(rowTitles()).toEqual(["Big news (Releases)", "Release 3", "Release 2"]));
    expect(row(/Big news \(Releases\)/)).toHaveAttribute("data-read", "true");
  });
});

describe("the feed's name in an opened feed article", () => {
  it("leads to the unread list of the feed and keeps the article open beside it", async () => {
    const { server, blog, newPost } = seeded();
    const { user, path } = renderApp({ server, route: `/unread/${newPost}` });
    const pane = await opened();
    await within(pane).findByRole("heading", { level: 2, name: "New post" });
    const name = await within(pane).findByRole("link", { name: "Blog" });
    expect(name).toHaveAttribute("href", `/f/${blog.id}/${newPost}`);

    await user.click(name);

    expect(path()).toBe(`/f/${blog.id}/${newPost}`);
    expect(within(list()).getByRole("heading", { level: 1, name: "Blog" })).toBeInTheDocument();
    expect(within(nav()).getByRole("link", { name: /Blog/ })).toHaveAttribute("aria-current", "page");
    expect(within(article()).getByRole("heading", { level: 2, name: "New post" })).toBeInTheDocument();
    // The list is the unread one the left pane opens: the article that was read is not in it.
    await waitFor(() => expect(rowTitles()).toEqual(["Old post"]));
  });

  it("leads to the list alone on a narrow screen, where the list and the article are not shown together", async () => {
    const { server, blog, newPost } = seeded();
    renderApp({ server, route: `/unread/${newPost}`, width: 390 });
    const pane = await opened();
    await within(pane).findByRole("heading", { level: 2, name: "New post" });
    expect(await within(pane).findByRole("link", { name: "Blog" })).toHaveAttribute("href", `/f/${blog.id}`);
  });

  it("is no link in the list of that feed", async () => {
    const { server, blog, newPost } = seeded();
    renderApp({ server, route: `/f/${blog.id}/${newPost}` });
    const pane = await opened();
    await within(pane).findByRole("heading", { level: 2, name: "New post" });
    expect(pane).toHaveTextContent("Blog");
    expect(within(pane).queryByRole("link", { name: "Blog" })).not.toBeInTheDocument();
  });
});

describe("the way to the feed's site above its list", () => {
  it("opens the site of the feed in a new tab", async () => {
    const { server, blog } = seeded();
    recordFetchSuccess(server.db, blog.id, { now: at(120), siteUrl: "https://blog.example.org/" });
    renderApp({ server, route: `/f/${blog.id}` });
    const site = await within(list()).findByRole("link", { name: "サイトを開く" });
    expect(site).toHaveAttribute("href", "https://blog.example.org/");
    expect(site).toHaveAttribute("target", "_blank");
    expect(site).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("is not shown for a feed whose site is not known", async () => {
    const { server, blog } = seeded();
    renderApp({ server, route: `/f/${blog.id}` });
    await within(list()).findByRole("button", { name: "購読フィードの設定" });
    expect(within(list()).queryByRole("link", { name: "サイトを開く" })).not.toBeInTheDocument();
  });
});

describe("the state of a feed's fetches above its list", () => {
  const banner = () => within(list()).queryByRole("status", { name: "購読フィードの取得の状態" });
  const findBanner = async () =>
    within(await screen.findByRole("region", { name: "記事の一覧" })).findByRole("status", { name: "購読フィードの取得の状態" });
  const DAY = 86_400_000;
  /** Makes the feed subscribed 400 days ago, with its last new item the given days ago. */
  function age(server: TestServer, id: number, lastNewDays: number) {
    const daysAgo = (days: number) => new Date(server.clock().getTime() - days * DAY).toISOString();
    server.db.prepare("UPDATE feeds SET created_at = ?, last_new_item_at = ? WHERE id = ?").run(daysAgo(400), daysAgo(lastNewDays), id);
  }

  it("says that the last fetch failed and why, with いま取得 and a link to the feed's row of the settings", async () => {
    const server = makeServer();
    const blog = feedOf(server, "Blog");
    recordFetchFailure(server.db, blog.id, { now: server.clock().toISOString(), error: "HTTP status 503: https://blog.example.org/feed.xml" });
    const { user } = renderApp({ server, route: `/f/${blog.id}` });

    const line = await findBanner();
    expect(line).toHaveTextContent("取得に失敗しました。理由: サイトがエラーを返しました（HTTP 503）");
    expect(within(line).getByRole("button", { name: "いま取得" })).toBeInTheDocument();
    // The list still says that it has nothing to show.
    expect(await within(list()).findByText(/ここに出す記事はありません/)).toBeInTheDocument();

    await user.click(within(line).getByRole("link", { name: "設定で直す" }));
    expect(await screen.findByRole("heading", { level: 1, name: "購読フィード" })).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Blog"));
    expect(document.activeElement!.closest("li")).toHaveAttribute("id", `feed-${blog.id}`);
  });

  it("says that the site answers the feed is gone and since when, and suggests unsubscribing in the settings", async () => {
    const server = makeServer();
    const blog = feedOf(server, "Blog");
    recordFetchFailure(server.db, blog.id, { now: "2026-02-27T09:00:00.000Z", error: "HTTP status 410: https://blog.example.org/feed.xml", gone: true });
    recordFetchFailure(server.db, blog.id, { now: server.clock().toISOString(), error: "HTTP status 410: https://blog.example.org/feed.xml", gone: true });
    renderApp({ server, route: `/f/${blog.id}` });

    const line = await findBanner();
    expect(line).toHaveTextContent("このフィードは配信を終えたと返しています（HTTP 410、2月27日から）。登録の解除をおすすめします。");
    expect(line).toHaveClass("text-error");
    expect(within(line).getByRole("link", { name: "設定で登録を解除する" })).toHaveAttribute("href", `/settings/feeds#feed-${blog.id}`);
    expect(within(line).getByRole("button", { name: "いま取得" })).toBeInTheDocument();
    expect(line).not.toHaveTextContent("取得に失敗しました");
  });

  it("goes once いま取得 succeeds", async () => {
    const server = makeServer();
    const blog = feedOf(server, "Blog");
    recordFetchFailure(server.db, blog.id, { now: server.clock().toISOString(), error: "timed out" });
    server.site.set(
      blog.url,
      `<?xml version="1.0"?><rss version="2.0"><channel><title>Blog</title><item><title>Back</title><guid>back</guid><link>https://blog.example.org/back</link><pubDate>Sun, 01 Mar 2026 09:00:00 GMT</pubDate></item></channel></rss>`,
    );
    const { user } = renderApp({ server, route: `/f/${blog.id}` });

    const line = await findBanner();
    expect(line).toHaveTextContent("時間内に応答がありませんでした");
    await user.click(within(line).getByRole("button", { name: "いま取得" }));

    expect(await screen.findByText("新しい記事を1件取得しました")).toBeInTheDocument();
    await waitFor(() => expect(banner()).not.toBeInTheDocument());
    await user.click(await within(list()).findByRole("button", { name: "新着1件" }));
    expect(await within(list()).findByText("Back")).toBeInTheDocument();
  });

  it("says that a feed is stale, with いま取得, and that a paused one is paused, without it", async () => {
    const server = makeServer();
    const old = feedOf(server, "Old");
    age(server, old.id, 61);
    const paused = feedOf(server, "Paused");
    updateFeed(server.db, paused.id, { enabled: false });
    const first = renderApp({ server, route: `/f/${old.id}` });

    let line = await findBanner();
    expect(line).toHaveTextContent("更新が止まっています。60日より長く、新しい記事が届いていません。");
    expect(within(line).getByRole("button", { name: "いま取得" })).toBeInTheDocument();
    expect(within(line).getByRole("link", { name: "設定を確かめる" })).toHaveAttribute("href", `/settings/feeds#feed-${old.id}`);
    first.unmount();

    renderApp({ server, route: `/f/${paused.id}` });
    line = await findBanner();
    expect(line).toHaveTextContent("取得を一時停止しています。");
    expect(within(line).queryByRole("button")).not.toBeInTheDocument();
    expect(within(line).getByRole("link", { name: "設定で再開する" })).toHaveAttribute("href", `/settings/feeds#feed-${paused.id}`);
  });

  it("shows nothing for a healthy feed", async () => {
    const { server, blog } = seeded();
    renderApp({ server, route: `/f/${blog.id}` });
    expect(await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("New post")).toBeInTheDocument();
    expect(banner()).not.toBeInTheDocument();
  });
});
