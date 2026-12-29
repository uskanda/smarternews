import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeServer, renderApp } from "../testing/harness.tsx";

const nav = () => screen.queryByRole("navigation", { name: "項目" });
const list = () => screen.queryByRole("region", { name: "記事の一覧" });
const article = () => screen.findByRole("article", { name: "記事" });
const focusButton = () => screen.findByRole("button", { name: "集中モード" });

function seeded() {
  const server = makeServer();
  const a = server.category("A");
  const older = server.article(a.id, { title: "Older story" });
  server.clock.advance(60_000);
  const newer = server.article(a.id, { title: "Newer story" });
  return { server, a, older, newer };
}

describe("focus mode", () => {
  it("hides the left pane and the list with f, and shows them again with f", async () => {
    const { server, a, newer } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}/${newer}` });
    await within(await article()).findByRole("heading", { level: 2, name: "Newer story" });
    expect(nav()).toBeInTheDocument();
    expect(list()).toBeInTheDocument();
    expect(await focusButton()).toHaveAttribute("aria-pressed", "false");

    await user.keyboard("f");

    await waitFor(() => expect(nav()).not.toBeInTheDocument());
    expect(list()).not.toBeInTheDocument();
    expect(await article()).toBeInTheDocument();
    expect(await focusButton()).toHaveAttribute("aria-pressed", "true");

    await user.keyboard("f");

    await waitFor(() => expect(nav()).toBeInTheDocument());
    expect(list()).toBeInTheDocument();
    expect(await focusButton()).toHaveAttribute("aria-pressed", "false");
  });

  it("is switched by the button under the body, and moves on to the next article with j", async () => {
    const { server, a, newer } = seeded();
    const { user, path } = renderApp({ server, route: `/c/${a.slug}/${newer}` });
    await within(await article()).findByRole("heading", { level: 2, name: "Newer story" });

    await user.click(await focusButton());
    await waitFor(() => expect(list()).not.toBeInTheDocument());

    await user.keyboard("j");

    await within(await article()).findByRole("heading", { level: 2, name: "Older story" });
    expect(path()).toContain(`/c/${a.slug}/`);
    expect(list()).not.toBeInTheDocument();
    expect(nav()).not.toBeInTheDocument();
  });

  it("ends when the article is closed, and does not come back with the next article", async () => {
    const { server, a, newer } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}/${newer}` });
    await within(await article()).findByRole("heading", { level: 2, name: "Newer story" });
    await user.keyboard("f");
    await waitFor(() => expect(list()).not.toBeInTheDocument());

    await user.click(screen.getByRole("link", { name: "一覧へ戻る" }));

    await waitFor(() => expect(nav()).toBeInTheDocument());
    await user.click(await within(list()!).findByRole("link", { name: /Older story/ }));
    await within(await article()).findByRole("heading", { level: 2, name: "Older story" });
    expect(list()).toBeInTheDocument();
    expect(nav()).toBeInTheDocument();
  });

  it("gives the left pane back when / asks for the search box", async () => {
    const { server, a, newer } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}/${newer}` });
    await within(await article()).findByRole("heading", { level: 2, name: "Newer story" });
    await user.keyboard("f");
    await waitFor(() => expect(nav()).not.toBeInTheDocument());

    await user.keyboard("/");

    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveFocus());
    expect(list()).toBeInTheDocument();
  });

  it("is not offered on a narrow screen, where the article is alone already", async () => {
    const { server, a, newer } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}/${newer}`, width: 390 });
    await within(await article()).findByRole("heading", { level: 2, name: "Newer story" });

    expect(screen.queryByRole("button", { name: "集中モード" })).not.toBeInTheDocument();
    await user.keyboard("f");
    expect(screen.getByRole("link", { name: "一覧へ戻る" })).toBeInTheDocument();
  });

  it("is not offered while no article is open", async () => {
    const { server, a } = seeded();
    const { user } = renderApp({ server, route: `/c/${a.slug}` });
    await within(list()!).findByRole("link", { name: /Newer story/ });

    await user.keyboard("f");

    expect(nav()).toBeInTheDocument();
    expect(list()).toBeInTheDocument();
  });
});
