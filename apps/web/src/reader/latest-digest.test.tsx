import { getArticle, updateListView, updateSettings } from "@smarternews/core";
import { materialLines, type FakeHandler } from "@smarternews/core/testing";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { resetDigestFoldState } from "../lib/digest-fold.ts";
import { makeServer, renderApp, type TestServer } from "../testing/harness.tsx";

/** A summary and one line for each listed category, drawn from every article of it. */
function scripted() {
  let summary = "";
  const handler: FakeHandler = (request) => {
    const categories = materialLines<{ id: number }>(request.prompt, 0);
    const articles = materialLines<{ id: number; categoryId: number | null }>(request.prompt, 1);
    return {
      executiveSummary: summary,
      sections: categories.map((category) => ({
        categoryId: category.id,
        lines: [{ text: `${summary} line`, articleIds: articles.filter((a) => a.categoryId === category.id).map((a) => a.id) }],
      })),
    };
  };
  return { handler, say: (next: string) => (summary = next) };
}

async function build(server: TestServer) {
  expect(server.digests.buildNow()).toBe("queued");
  await server.digests.idle();
}

/** A morning digest on two stories, and a story that came after it. */
async function morning() {
  const script = scripted();
  const server = makeServer("2026-03-01T06:00:00.000Z", { digest: script.handler });
  const security = server.category("Security");
  const first = server.article(security.id, { title: "First story" });
  const second = server.article(security.id, { title: "Second story" });
  server.clock.set("2026-03-01T07:00:00.000Z");
  script.say("Morning summary");
  await build(server);
  server.clock.set("2026-03-01T08:00:00.000Z");
  const later = server.article(security.id, { title: "Later story" });
  return { server, script, security, first, second, later };
}

const list = () => screen.getByRole("region", { name: "記事の一覧" });
const digest = () => within(list()).getByRole("region", { name: /のダイジェスト$/ });
const fold = () => within(digest()).getByRole("button", { name: /のダイジェスト$/ });
const rowTitles = () =>
  within(list())
    .getAllByRole("listitem")
    .filter((item) => item.closest("[data-latest-digest]") === null)
    .map((item) => item.querySelector("[data-title]")?.textContent);
const digestEntry = () => within(screen.getByRole("navigation", { name: "項目" })).getByRole("link", { name: /^ダイジェスト/ });

describe("the latest digest above the unread articles", () => {
  it("stands open above the rows, with its summary, its lines and their source articles", async () => {
    const { server } = await morning();
    renderApp({ server, route: "/unread" });

    expect(await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Morning summary")).toBeInTheDocument();
    expect(fold()).toHaveAccessibleName("2026年3月1日 07:00 のダイジェスト");
    expect(fold()).toHaveAttribute("aria-expanded", "true");
    expect(within(digest()).getByText("Morning summary line")).toBeInTheDocument();
    expect(within(digest()).getAllByRole("link").map((link) => link.textContent)).toEqual(["Second story", "First story", "ダイジェストの画面で開く"]);
    // The rows of the list follow it.
    expect(await within(list()).findByRole("link", { name: /Later story/ })).toBeInTheDocument();
  });

  it("is not shown before the first digest, in another list, or in search results", async () => {
    const none = makeServer();
    none.article(none.category().id, { title: "A story" });
    const first = renderApp({ server: none, route: "/unread" });
    await screen.findByRole("link", { name: /A story/ });
    expect(within(list()).queryByRole("region")).not.toBeInTheDocument();
    first.unmount();

    const { server } = await morning();
    renderApp({ server, route: "/all" });
    await screen.findByRole("link", { name: /Later story/ });
    expect(within(list()).queryByRole("region")).not.toBeInTheDocument();
  });

  it("never shows a digest made of a list", async () => {
    const { server, script, first } = await morning();
    server.db.prepare("UPDATE articles SET starred = 1 WHERE id = ?").run(first);
    server.clock.set("2026-03-01T09:00:00.000Z");
    script.say("List summary");
    expect(server.digests.buildFromList({ type: "starred" })).toBe("queued");
    await server.digests.idle();
    renderApp({ server, route: "/unread" });

    expect(await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Morning summary")).toBeInTheDocument();
    expect(screen.queryByText("List summary")).not.toBeInTheDocument();
  });

  it("folds to its heading, stays folded after a reload, and opens again for the next digest", async () => {
    const { server, script } = await morning();
    const first = renderApp({ server, route: "/unread" });
    await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Morning summary");

    await first.user.click(fold());
    expect(fold()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Morning summary")).not.toBeInTheDocument();
    expect(within(digest()).queryByRole("button", { name: "この期間の未読を既読にする" })).not.toBeInTheDocument();
    first.unmount();

    const second = renderApp({ server, route: "/unread" });
    await screen.findByRole("link", { name: /Later story/ });
    expect(fold()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Morning summary")).not.toBeInTheDocument();
    // Opened by hand, it is shown again.
    await second.user.click(fold());
    expect(await within(digest()).findByText("Morning summary")).toBeInTheDocument();
    await second.user.click(fold());
    second.unmount();

    server.clock.set("2026-03-01T19:00:00.000Z");
    script.say("Evening summary");
    await build(server);
    renderApp({ server, route: "/unread" });
    expect(await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Evening summary")).toBeInTheDocument();
    expect(fold()).toHaveAttribute("aria-expanded", "true");
  });

  it("opens a source article in the list of unread articles", async () => {
    const { server, first } = await morning();
    const { user, path } = renderApp({ server, route: "/unread" });
    await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Morning summary");

    await user.click(within(digest()).getByRole("link", { name: "First story" }));

    expect(path()).toBe(`/unread/${first}`);
    expect(await screen.findByRole("heading", { name: "First story" })).toBeInTheDocument();
    // The digest stays where it was, for the next source article.
    expect(within(digest()).getByText("Morning summary")).toBeInTheDocument();
  });

  it("marks the unread articles of its period as read, leaves the later ones, and undoes it", async () => {
    const { server, first, second, later } = await morning();
    const { user } = renderApp({ server, route: "/unread" });
    await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Morning summary");
    await within(list()).findByRole("link", { name: /Later story/ });

    await user.click(within(digest()).getByRole("button", { name: "この期間の未読を既読にする" }));

    const status = await screen.findByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("2件を既読にしました"));
    expect([first, second, later].map((id) => getArticle(server.db, id).isRead)).toEqual([true, true, false]);
    // The rows of the period go; the digest keeps its links to them.
    await waitFor(() => expect(rowTitles()).toEqual(["Later story"]));
    expect(within(digest()).getByRole("link", { name: "First story" })).toBeInTheDocument();

    await user.click(within(status).getByRole("button", { name: "取り消す" }));

    await waitFor(() => expect([first, second].map((id) => getArticle(server.db, id).isRead)).toEqual([false, false]));
    await waitFor(() => expect(rowTitles()).toEqual(["Later story", "Second story", "First story"]));
  });

  it("says so when the period has no unread article left, and offers no undo", async () => {
    const { server, first, second } = await morning();
    for (const id of [first, second]) server.db.prepare("UPDATE articles SET is_read = 1 WHERE id = ?").run(id);
    const { user } = renderApp({ server, route: "/unread" });
    await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Morning summary");

    await user.click(within(digest()).getByRole("button", { name: "この期間の未読を既読にする" }));

    const status = await screen.findByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("この期間の未読はありません"));
    expect(within(status).queryByRole("button", { name: "取り消す" })).not.toBeInTheDocument();
  });

  it("says when the marking failed", async () => {
    const { server, first } = await morning();
    let offline = false;
    const { user } = renderApp({ server, route: "/unread", offline: () => offline });
    await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Morning summary");

    offline = true;
    await user.click(within(digest()).getByRole("button", { name: "この期間の未読を既読にする" }));

    expect(await screen.findByText("既読にできませんでした。もう一度試してください。")).toBeInTheDocument();
    expect(getArticle(server.db, first).isRead).toBe(false);
  });
});

describe("the mark beside the entry of digests", () => {
  const openedAt = (server: TestServer) => server.db.prepare("SELECT opened_at FROM digests ORDER BY id DESC").get()!.opened_at;

  it("stands there while the latest digest was never shown, and goes once the digests page shows it", async () => {
    const { server } = await morning();
    const { user } = renderApp({ server, route: "/all" });

    await waitFor(() => expect(digestEntry()).toHaveTextContent("新着"));
    expect(openedAt(server)).toBeNull();

    await user.click(digestEntry());
    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Morning summary");

    await waitFor(() => expect(openedAt(server)).toBe("2026-03-01T08:00:00.000Z"));
    await waitFor(() => expect(digestEntry()).not.toHaveTextContent("新着"));
  });

  it("goes once the list of unread articles shows the digest open, and stays while it is folded", async () => {
    const { server, script } = await morning();
    const first = renderApp({ server, route: "/unread" });
    await within(await screen.findByRole("region", { name: "記事の一覧" })).findByText("Morning summary");
    await waitFor(() => expect(openedAt(server)).not.toBeNull());
    await waitFor(() => expect(digestEntry()).not.toHaveTextContent("新着"));
    await first.user.click(fold());
    first.unmount();

    // The next digest is shown open, so a fold is put on it before the page comes back.
    server.clock.set("2026-03-01T19:00:00.000Z");
    script.say("Evening summary");
    await build(server);
    const evening = Number(server.db.prepare("SELECT max(id) AS id FROM digests").get()!.id);
    window.localStorage.setItem("smarternews.digest.folded", String(evening));
    resetDigestFoldState();
    renderApp({ server, route: "/unread" });

    await waitFor(() => expect(digestEntry()).toHaveTextContent("新着"));
    expect(fold()).toHaveAttribute("aria-expanded", "false");
    expect(openedAt(server)).toBeNull();
  });

  it("is not there without a digest, nor for a digest made of a list", async () => {
    const script = scripted();
    const server = makeServer("2026-03-01T06:00:00.000Z", { digest: script.handler });
    const story = server.article(server.category().id, { title: "A story" });
    server.db.prepare("UPDATE articles SET starred = 1 WHERE id = ?").run(story);
    script.say("List summary");
    expect(server.digests.buildFromList({ type: "starred" })).toBe("queued");
    await server.digests.idle();
    renderApp({ server, route: "/all" });

    await screen.findByRole("link", { name: /A story/ });
    expect(digestEntry()).not.toHaveTextContent("新着");
  });
});

describe("the default order of the lists", () => {
  const sortButton = () => within(list()).getByRole("button", { name: /^並び順/ });

  it("orders every list that keeps no order of its own, and leaves the lists that keep one", async () => {
    const server = makeServer();
    const category = server.category();
    server.article(category.id, { title: "Minor", importance: 1 });
    server.clock.advance(60_000);
    server.article(category.id, { title: "Major", importance: 5 });
    server.clock.advance(60_000);
    server.article(category.id, { title: "Newest", importance: 1 });
    updateSettings(server.db, { defaultSort: "relevance" });
    updateListView(server.db, "all", { sort: "oldest" });
    const { user } = renderApp({ server, route: "/unread" });

    await screen.findByRole("link", { name: /Major/ });
    expect(sortButton()).toHaveAccessibleName("並び順：関連度順");
    expect(rowTitles()[0]).toBe("Major");

    await user.click(within(screen.getByRole("navigation", { name: "項目" })).getByRole("link", { name: /^すべて/ }));
    await waitFor(() => expect(sortButton()).toHaveAccessibleName("並び順：古い順"));
  });
});
