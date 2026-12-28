import { getArticle } from "@smarternews/core";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeServer, renderApp } from "../testing/harness.tsx";

const HOUR = 3_600_000;
const list = () => screen.getByRole("region", { name: "記事の一覧" });
const menuButton = () => screen.getByRole("button", { name: "期間を選んで既読にする" });
const ABOVE = "選んだ記事より上の記事";

/** Category A holds four unread articles an hour apart: the list shows them newest first, `Fourth` at the top. */
function seeded() {
  const server = makeServer();
  const a = server.category("A");
  const ids: number[] = [];
  for (const title of ["First", "Second", "Third", "Fourth"]) {
    ids.push(server.article(a.id, { title: `${title} story` }));
    server.clock.advance(HOUR);
  }
  const [first, second, third, fourth] = ids as [number, number, number, number];
  return { server, a, first, second, third, fourth };
}

describe("marking the rows above the chosen article as read", () => {
  it("is not in the menu while no article is chosen", async () => {
    const { server, a } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}` });
    await within(list()).findByRole("link", { name: /Fourth story/ });

    await user.click(menuButton());

    expect(screen.queryByRole("menuitem", { name: ABOVE })).not.toBeInTheDocument();
  });

  it("marks only the unread rows above the chosen one, keeps them in the list, and undoes it", async () => {
    const { server, a, first, second, third, fourth } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}/${second}` });
    await within(list()).findByRole("link", { name: /Fourth story/ });

    await user.click(menuButton());
    await user.click(screen.getByRole("menuitem", { name: ABOVE }));

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("2件を既読にしました");
    expect(getArticle(server.db, fourth).isRead).toBe(true);
    expect(getArticle(server.db, third).isRead).toBe(true);
    expect(getArticle(server.db, first).isRead).toBe(false);
    // The rows stay where they are, as rows read during a visit do.
    expect(within(list()).getByRole("link", { name: /Fourth story/ })).toBeInTheDocument();
    expect(within(list()).getByRole("link", { name: /Third story/ })).toBeInTheDocument();

    await user.click(within(status).getByRole("button", { name: "取り消す" }));
    await waitFor(() => expect(getArticle(server.db, fourth).isRead).toBe(false));
    expect(getArticle(server.db, third).isRead).toBe(false);
    // Opening the chosen article read it; undoing leaves that alone.
    await waitFor(() => expect(getArticle(server.db, second).isRead).toBe(true));
    expect(getArticle(server.db, first).isRead).toBe(false);
  });

  it("does the same with Shift+M", async () => {
    const { server, a, first, third, fourth } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}/${third}` });
    await within(list()).findByRole("link", { name: /Fourth story/ });

    await user.keyboard("{Shift>}M{/Shift}");

    expect(await screen.findByRole("status")).toHaveTextContent("1件を既読にしました");
    expect(getArticle(server.db, fourth).isRead).toBe(true);
    expect(getArticle(server.db, first).isRead).toBe(false);
  });

  it("says so when nothing above is unread, without an undo", async () => {
    const { server, a, third, fourth } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}/${fourth}` });
    await within(list()).findByRole("link", { name: /Third story/ });

    await user.keyboard("{Shift>}M{/Shift}");

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("選んだ記事より上に未読はありません");
    expect(within(status).queryByRole("button", { name: "取り消す" })).not.toBeInTheDocument();
    expect(getArticle(server.db, third).isRead).toBe(false);
  });

  it("shows the rows unread again and says so when the request fails", async () => {
    const { server, a, second, fourth } = seeded();
    const { user } = renderApp({
      server,
      route: `/c/${a.slug}/${second}`,
      hold: (request) => (request.startsWith("POST") && request.includes("/articles/mark-read") ? Promise.reject(new Error("down")) : undefined),
    });
    await within(list()).findByRole("link", { name: /Fourth story/ });

    await user.keyboard("{Shift>}M{/Shift}");

    expect(await screen.findByRole("status")).toHaveTextContent("既読にできませんでした");
    expect(getArticle(server.db, fourth).isRead).toBe(false);
  });

  it("is not offered where marking all as read is not", async () => {
    const { server, second } = seeded();
    const { user } = renderApp({ server, route: `/recently-read/${second}` });
    await screen.findByRole("heading", { level: 1, name: "最近読んだ記事" });

    await user.keyboard("{Shift>}M{/Shift}");

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
