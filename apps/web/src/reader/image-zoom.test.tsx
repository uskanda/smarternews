import { insertFeed } from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { relayPath } from "@smarternews/server/testing";
import { makeServer, renderApp } from "../testing/harness.tsx";

const opened = () => screen.findByRole("article", { name: "記事" });
const CHART = "https://img.example.org/a.png";

function withBody(body: string) {
  const server = makeServer();
  const tools = server.category("Tools");
  const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: tools.id }, server.clock);
  const id = seedFeedArticle(server.db, feed.id, { title: "Pictures", body });
  return { server, route: `/c/tools/${id}`, id };
}

/** The image of the body once it has arrived, and the button around it. */
async function loadedImage(name: string) {
  const image = await within(await opened()).findByRole("img", { name });
  fireEvent.load(image);
  const button = image.closest("button")!;
  await waitFor(() => expect(button).toBeEnabled());
  return { image, button };
}

describe("enlarging an image of a feed article", () => {
  it("shows the image over the window from the same relay address, and closes with Escape, giving the focus back", async () => {
    const { user } = renderApp(withBody(`Before.\n\n![A chart](${CHART})\n\nAfter.`));
    const { button } = await loadedImage("A chart");
    expect(button).toHaveAccessibleName("画像を拡大する：A chart");

    await user.click(button);

    const dialog = await screen.findByRole("dialog", { name: "A chart" });
    const large = within(dialog).getByRole("img", { name: "A chart" });
    expect(large).toHaveAttribute("src", relayPath(CHART));
    expect(large).toHaveAttribute("referrerpolicy", "no-referrer");

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("opens with the keyboard and closes with the button", async () => {
    const { user } = renderApp(withBody(`![](${CHART})\n\nAfter.`));
    await within(await opened()).findByText("After.");
    const image = (await opened()).querySelector("img")!;
    fireEvent.load(image);
    const button = image.closest("button")!;
    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveAccessibleName("画像を拡大する");

    button.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "画像" });

    await user.click(within(dialog).getByRole("button", { name: "閉じる" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps the reader's keys off while the image is over the window", async () => {
    const setup = withBody(`![A chart](${CHART})`);
    const other = seedFeedArticle(setup.server.db, 1, { title: "Another", body: "Text." });
    const { user, path } = renderApp(setup);
    const { button } = await loadedImage("A chart");
    await user.click(button);
    await screen.findByRole("dialog", { name: "A chart" });

    await user.keyboard("jk");

    expect(path()).toContain(`/${setup.id}`);
    expect(path()).not.toContain(`/${other}`);
    expect(screen.getByRole("dialog", { name: "A chart" })).toBeInTheDocument();
  });

  it("is not offered before the image has arrived", async () => {
    renderApp(withBody(`![A chart](${CHART})`));
    const image = await within(await opened()).findByRole("img", { name: "A chart" });

    expect(image.closest("button")).toBeDisabled();
  });

  it("leaves an image inside a link to the link", async () => {
    renderApp(withBody(`[![A chart](${CHART})](https://blog.example.org/chart)`));
    const image = await within(await opened()).findByRole("img", { name: "A chart" });

    expect(image.closest("button")).toBeNull();
    expect(image.closest("a")).toHaveAttribute("href", "https://blog.example.org/chart");
  });
});
