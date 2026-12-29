import { getArticle, insertFeed } from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeServer, renderApp, type TestServer } from "../testing/harness.tsx";

const nav = () => screen.getByRole("navigation", { name: "項目" });
const list = () => screen.getByRole("region", { name: "記事の一覧" });
const rowTitles = () => within(list()).queryAllByRole("listitem").map((item) => item.querySelector("[data-title]")?.textContent);
const at = (minutes: number) => new Date(Date.parse("2026-03-01T10:00:00.000Z") + minutes * 60_000).toISOString();
const entry = () => within(nav()).getByRole("link", { name: /更新の少ないフィード/ });

function feedOf(server: TestServer, title: string) {
  return insertFeed(server.db, { url: `https://${title.toLowerCase()}.example.org/feed.xml`, title, categoryId: null }, server.clock);
}

/** "Busy" stored six articles lately and "Quiet" two: only Quiet delivers little. */
function seeded() {
  const server = makeServer();
  const busy = feedOf(server, "Busy");
  const quiet = feedOf(server, "Quiet");
  const busyIds = [1, 2, 3, 4, 5, 6].map((n) => seedFeedArticle(server.db, busy.id, { title: `Busy ${n}`, at: at(n) }));
  const rare = seedFeedArticle(server.db, quiet.id, { title: "Rare one", at: at(20) });
  const rarer = seedFeedArticle(server.db, quiet.id, { title: "Rare two", at: at(30) });
  return { server, busy, quiet, busyIds, rare, rarer };
}

describe("the list of the feeds that deliver little", () => {
  it("is an entry below 購読フィード with the unread count, and lists only the articles of such feeds", async () => {
    const { server } = seeded();
    const { user } = renderApp({ server });
    await waitFor(() => expect(entry()).toHaveTextContent("更新の少ないフィード、未読2件"));

    await user.click(entry());

    expect(await screen.findByRole("heading", { name: "更新の少ないフィード" })).toBeInTheDocument();
    await waitFor(() => expect(rowTitles()).toEqual(["Rare two", "Rare one"]));
    expect(screen.queryByRole("button", { name: /並び順/ })).not.toBeInTheDocument();
  });

  it("counts down as an article is read, and marks only its own articles read all at once", async () => {
    const { server, busyIds, rare, rarer } = seeded();
    const { user } = renderApp({ server, route: "/infrequent" });
    await within(list()).findByRole("link", { name: /Rare two/ });

    await user.click(within(list()).getByRole("link", { name: /Rare two/ }));
    await waitFor(() => expect(entry()).toHaveTextContent("未読1件"));

    await user.click(screen.getByRole("button", { name: "すべて既読にする" }));
    expect(await screen.findByText("1件を既読にしました")).toBeInTheDocument();
    expect(getArticle(server.db, rare).isRead).toBe(true);
    expect(getArticle(server.db, rarer).isRead).toBe(true);
    expect(busyIds.map((id) => getArticle(server.db, id).isRead)).toEqual([false, false, false, false, false, false]);
  });

  it("says what the list holds while it is empty", async () => {
    const server = makeServer();
    const busy = feedOf(server, "Busy");
    for (const n of [1, 2, 3, 4, 5, 6]) seedFeedArticle(server.db, busy.id, { title: `Busy ${n}`, at: at(n) });
    renderApp({ server, route: "/infrequent" });

    expect(await within(list()).findByText(/直近30日に保存した記事が5件以下の購読フィードの記事が、ここに並びます。/)).toBeInTheDocument();
  });
});
