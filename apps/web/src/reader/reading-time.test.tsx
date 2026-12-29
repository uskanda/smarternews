import { insertFeed } from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeServer, renderApp } from "../testing/harness.tsx";

const opened = () => screen.findByRole("article", { name: "記事" });

function withBody(body: string) {
  const server = makeServer();
  const tools = server.category("Tools");
  const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: tools.id }, server.clock);
  const id = seedFeedArticle(server.db, feed.id, { title: "Long read", body });
  return { server, route: `/c/tools/${id}` };
}

describe("the time an article takes to read", () => {
  it("is said beside the date of an article that takes two minutes or more", async () => {
    renderApp(withBody("あ".repeat(2000)));
    const article = await opened();
    await within(article).findByRole("heading", { level: 2, name: "Long read" });

    expect(within(article).getByText("読む目安 約4分")).toBeInTheDocument();
  });

  it("is not said for a short article, nor in the rows of the list", async () => {
    renderApp(withBody("Short words."));
    const article = await opened();
    await within(article).findByRole("heading", { level: 2, name: "Long read" });

    expect(screen.queryByText(/読む目安/)).not.toBeInTheDocument();
  });

  it("stays out of the rows of the list for a long article too", async () => {
    renderApp(withBody("あ".repeat(2000)));
    await within(await opened()).findByText("読む目安 約4分");

    expect(within(screen.getByRole("region", { name: "記事の一覧" })).queryByText(/読む目安/)).not.toBeInTheDocument();
  });
});
