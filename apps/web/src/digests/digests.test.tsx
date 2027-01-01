import { getArticle, updateSettings } from "@smarternews/core";
import { materialLines, type FakeHandler } from "@smarternews/core/testing";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeServer, renderApp, type TestServer } from "../testing/harness.tsx";

/** A summary and one line for each listed category, drawn from every article of it, named after the clock. */
function answer(summary: string): FakeHandler {
  return (request) => {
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
}

/** Answers with the summary the test sets before each digest. */
function scripted() {
  let summary = "";
  const handler: FakeHandler = (request) => answer(summary)(request);
  return { handler, say: (next: string) => (summary = next) };
}

async function build(server: TestServer) {
  expect(server.digests.buildNow()).toBe("queued");
  await server.digests.idle();
}

/** A morning digest on Security, and an evening one on Security and Tools. */
async function twoDigests() {
  const script = scripted();
  const server = makeServer("2026-03-01T06:00:00.000Z", { digest: script.handler });
  const security = server.category("Security");
  const tools = server.category("Tools");
  const morning = server.article(security.id, { title: "Morning story" });
  server.clock.set("2026-03-01T07:00:00.000Z");
  script.say("Morning summary");
  await build(server);
  server.clock.set("2026-03-01T18:00:00.000Z");
  const evening = server.article(security.id, { title: "Evening story" });
  const tool = server.article(tools.id, { title: "Tool story" });
  server.clock.set("2026-03-01T19:00:00.000Z");
  script.say("Evening summary");
  await build(server);
  return { server, security, tools, morning, evening, tool, script };
}

const page = () => screen.getByRole("region", { name: "ダイジェスト" });
const past = () => screen.getByRole("navigation", { name: "過去のダイジェスト" });

describe("the digests page", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the latest digest with its period, summary and sections, and lists every digest", async () => {
    const { server } = await twoDigests();
    renderApp({ server, route: "/digests" });

    expect(await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary")).toBeInTheDocument();
    const shown = page();
    expect(shown).toHaveTextContent("2026年3月1日 07:00");
    expect(shown).toHaveTextContent("2026年3月1日 19:00");
    const headings = within(shown).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(headings).toEqual(["Security", "Tools"]);
    expect(within(past()).getAllByRole("link")).toHaveLength(2);
    expect(within(past()).getAllByRole("link")[0]).toHaveTextContent("19:00");
    expect(within(past()).getAllByRole("link")[1]).toHaveTextContent("07:00");
  });

  it("shows a digest of a list with the label 一覧 and what it was made of, in place of its period", async () => {
    const { server, script, morning } = await twoDigests();
    server.db.prepare("UPDATE articles SET starred = 1 WHERE id = ?").run(morning);
    server.clock.set("2026-03-01T20:00:00.000Z");
    script.say("List summary");
    expect(server.digests.buildFromList({ type: "starred" })).toBe("queued");
    await server.digests.idle();
    renderApp({ server, route: "/digests" });

    expect(await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("List summary")).toBeInTheDocument();
    expect(page()).toHaveTextContent("対象 スター・記事 1件");
    expect(page()).not.toHaveTextContent("期間");
    const first = within(past()).getAllByRole("link")[0]!;
    expect(first).toHaveTextContent("一覧");
    expect(first).toHaveTextContent("スター");
    expect(within(past()).getAllByRole("link")[1]).toHaveTextContent("手動");
  });

  it("opens a past digest from the list, and opens it again after a reload", async () => {
    const { server } = await twoDigests();
    const first = renderApp({ server, route: "/digests" });
    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");

    await first.user.click(within(past()).getAllByRole("link")[1]!);

    expect(await within(page()).findByText("Morning summary")).toBeInTheDocument();
    expect(within(page()).getByText("Morning summary line")).toBeInTheDocument();
    const opened = first.path();
    expect(opened).toMatch(/^\/digests\/\d+$/);
    expect(within(past()).getAllByRole("link")[1]).toHaveAttribute("aria-current", "page");

    first.unmount();
    renderApp({ server, route: opened });
    expect(await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Morning summary")).toBeInTheDocument();
  });

  it("links each line to its source articles by title, and leaves out the deleted ones", async () => {
    const { server, evening, tool } = await twoDigests();
    server.db.prepare("DELETE FROM articles WHERE id = ?").run(tool);
    const { user, path } = renderApp({ server, route: "/digests" });
    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");

    expect(within(page()).queryByRole("link", { name: "Tool story" })).not.toBeInTheDocument();
    await user.click(within(page()).getByRole("link", { name: "Evening story" }));

    expect(path()).toBe(`/all/${evening}`);
    expect(await screen.findByRole("heading", { name: "Evening story" })).toBeInTheDocument();
  });

  it("links the words that speak of an article to it, in the summary and in a line, and sets each category in a paragraph", async () => {
    const server = makeServer("2026-03-01T06:00:00.000Z", {
      digest: (request) => {
        const articles = materialLines<{ id: number; categoryId: number; title: string }>(request.prompt, 1);
        const first = articles.find((article) => article.title === "Fix story");
        const second = articles.find((article) => article.title === "Tool story");
        return {
          executiveSummary: `A [fix was released](${first!.id}) today.\n\nThe [build tool](${second!.id}) got faster.`,
          sections: [{ categoryId: first!.categoryId, lines: [{ text: `Update soon: [the fix](${first!.id}) is out.`, articleIds: [first!.id] }] }],
        };
      },
    });
    const security = server.category("Security");
    const tools = server.category("Tools");
    const fix = server.article(security.id, { title: "Fix story" });
    const tool = server.article(tools.id, { title: "Tool story" });
    server.clock.set("2026-03-01T07:00:00.000Z");
    await build(server);
    server.db.prepare("DELETE FROM articles WHERE id = ?").run(tool);
    const { user, path } = renderApp({ server, route: "/digests" });

    const summary = await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText(/today\.$/);
    // One paragraph for each category, without the marks.
    expect(summary.tagName).toBe("P");
    expect(summary).toHaveTextContent("A fix was released today.");
    const second = within(page()).getByText("The build tool got faster.");
    expect(second.tagName).toBe("P");
    expect(second).not.toBe(summary);
    // The words of a link to a deleted article are plain text.
    expect(within(page()).queryByRole("link", { name: "build tool" })).not.toBeInTheDocument();
    // A source the line links to in its text is not listed again below it.
    expect(within(page()).getByRole("link", { name: "the fix" })).toBeInTheDocument();
    expect(within(page()).queryByRole("link", { name: "Fix story" })).not.toBeInTheDocument();

    await user.click(within(page()).getByRole("link", { name: "fix was released" }));

    expect(path()).toBe(`/all/${fix}`);
  });

  /** Scrolls a region as the reader would. */
  function scroll(region: HTMLElement, top: number) {
    region.scrollTop = top;
    fireEvent.scroll(region);
  }

  it("comes back where it was left after a source article on a narrow screen", async () => {
    const { server } = await twoDigests();
    const { user, path, back } = renderApp({ server, route: "/digests", width: 390 });
    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");
    scroll(page().parentElement!, 360);

    await user.click(within(page()).getByRole("link", { name: "Evening story" }));
    expect(path()).toMatch(/^\/all\/\d+$/);
    await back();

    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");
    expect(page().parentElement!.scrollTop).toBe(360);
  });

  it("puts back both the list and the digest on a wide screen", async () => {
    const { server } = await twoDigests();
    const { user, back } = renderApp({ server, route: "/digests", width: 1280 });
    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");
    scroll(page().parentElement!, 280);
    scroll(past().parentElement!, 90);

    await user.click(within(page()).getByRole("link", { name: "Evening story" }));
    await screen.findByRole("heading", { name: "Evening story" });
    await back();

    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");
    expect(page().parentElement!.scrollTop).toBe(280);
    expect(past().parentElement!.scrollTop).toBe(90);
  });

  it("starts from the top when the page is opened anew", async () => {
    const { server } = await twoDigests();
    const { user } = renderApp({ server, route: "/digests", width: 1280 });
    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");
    scroll(page().parentElement!, 280);

    await user.click(within(page()).getByRole("link", { name: "Evening story" }));
    await screen.findByRole("heading", { name: "Evening story" });
    await user.click(screen.getByRole("link", { name: /^ダイジェスト/ }));

    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");
    expect(page().parentElement!.scrollTop).toBe(0);
  });

  it("says that there is no digest yet and when digests are made", async () => {
    const server = makeServer();
    updateSettings(server.db, { digestSchedule: ["07:00", "19:00"] });
    renderApp({ server, route: "/digests" });

    expect(await screen.findByText("ダイジェストはまだありません。")).toBeInTheDocument();
    expect(await screen.findByText(/07:00、19:00/)).toBeInTheDocument();
  });

  it("says that digests are made by hand only when there are no times", async () => {
    const server = makeServer();
    updateSettings(server.db, { digestSchedule: [] });
    renderApp({ server, route: "/digests" });

    expect(await screen.findByText("ダイジェストはまだありません。")).toBeInTheDocument();
    expect(await screen.findByText(/時刻では作りません/)).toBeInTheDocument();
  });

  it("makes a digest now, says so while it is made, and shows it when it is done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const server = makeServer("2026-03-01T06:00:00.000Z", {
      digest: async (request) => {
        await gate;
        return answer("Fresh summary")(request);
      },
    });
    server.article(server.category("Security").id, { title: "Story" });
    const { user, requests } = renderApp({ server, route: "/digests" });
    await screen.findByText("ダイジェストはまだありません。");

    await user.click(screen.getByRole("button", { name: "いま作る" }));

    expect(await screen.findByText(/作っています/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "いま作る" })).toBeDisabled());
    expect(requests.filter((request) => request === "POST /api/v1/digests")).toHaveLength(1);

    release();
    await server.digests.idle();
    await vi.advanceTimersByTimeAsync(5_500);

    expect(await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Fresh summary")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "いま作る" })).toBeEnabled());
    expect(screen.queryByText(/作っています/)).not.toBeInTheDocument();
  });

  it("says when the latest digest could not be made and why, and no longer once one is made", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let down = true;
    const server = makeServer("2026-03-01T06:00:00.000Z", {
      digest: (request) => {
        if (down) throw new Error("the provider answered with HTTP status 401");
        return answer("Made after all")(request);
      },
    });
    server.article(server.category("Security").id, { title: "Story" });
    server.digests.buildNow();
    await server.digests.idle();
    const { user } = renderApp({ server, route: "/digests" });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "2026年3月1日 06:00 のダイジェストは作れませんでした（the provider answered with HTTP status 401）。「いま作る」でやり直せます。",
    );

    down = false;
    server.clock.set("2026-03-01T06:10:00.000Z");
    await user.click(screen.getByRole("button", { name: "いま作る" }));
    await server.digests.idle();
    await vi.advanceTimersByTimeAsync(5_500);

    expect(await screen.findByText("Made after all")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("says that the period holds no article", async () => {
    const server = makeServer("2026-03-01T06:00:00.000Z", { digest: answer("Never") });
    const { user } = renderApp({ server, route: "/digests" });
    await screen.findByText("ダイジェストはまだありません。");

    await user.click(screen.getByRole("button", { name: "いま作る" }));

    expect(await screen.findByText(/期間内に記事がない/)).toBeInTheDocument();
    expect(server.llmRequests.digest).toHaveLength(0);
  });

  it("says that the day reached its limit", async () => {
    const server = makeServer("2026-03-01T06:00:00.000Z", { digest: answer("Never"), digestsPerDay: 0 });
    server.article(server.category().id);
    const { user } = renderApp({ server, route: "/digests" });
    await screen.findByText("ダイジェストはまだありません。");

    await user.click(screen.getByRole("button", { name: "いま作る" }));

    expect(await screen.findByText(/1日の上限/)).toBeInTheDocument();
  });

  it("says that a digest is already being made when the server is making one", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const server = makeServer("2026-03-01T06:00:00.000Z", {
      digest: async (request) => {
        await gate;
        return answer("Other")(request);
      },
    });
    server.article(server.category().id);
    const { user } = renderApp({ server, route: "/digests" });
    await screen.findByText("ダイジェストはまだありません。");
    server.digests.buildNow();

    await user.click(screen.getByRole("button", { name: "いま作る" }));

    expect(await screen.findByText(/すでに作っています/)).toBeInTheDocument();
    release();
    await server.digests.idle();
  });

  describe("a digest made while the page is open", () => {
    /** Two digests, the page open on the latest, and a third one made by the server. */
    async function third() {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const made = await twoDigests();
      const view = renderApp({ server: made.server, route: "/digests" });
      expect(await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary")).toBeInTheDocument();
      made.server.clock.set("2026-03-01T22:00:00.000Z");
      made.server.article(made.security.id, { title: "Night story" });
      made.server.clock.set("2026-03-01T23:00:00.000Z");
      made.script.say("Night summary");
      return { ...made, ...view };
    }

    it("keeps the digest shown, and links to the new one beside いま作る", async () => {
      const { server, user } = await third();
      await build(server);

      await vi.advanceTimersByTimeAsync(61_000);

      await waitFor(() => expect(within(past()).getAllByRole("link")).toHaveLength(3));
      expect(within(page()).getByText("Evening summary")).toBeInTheDocument();
      const latest = within(past()).getAllByRole("link")[0]!.getAttribute("href");
      const fresh = screen.getByRole("link", { name: "新しいダイジェストがあります" });
      expect(fresh).toHaveAttribute("href", latest);

      await user.click(fresh);

      expect(await within(page()).findByText("Night summary")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "新しいダイジェストがあります" })).not.toBeInTheDocument();
    });

    it("shows the new one when it was asked for here", async () => {
      const { user } = await third();

      await user.click(screen.getByRole("button", { name: "いま作る" }));
      await vi.advanceTimersByTimeAsync(5_500);

      expect(await within(page()).findByText("Night summary")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "新しいダイジェストがあります" })).not.toBeInTheDocument();
    });

    it("says only that one is being made when it was not asked for here, and shows the first one when it is done", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const server = makeServer("2026-03-01T06:00:00.000Z", {
        digest: async (request) => {
          await gate;
          return answer("Made on schedule")(request);
        },
      });
      server.article(server.category().id);
      server.digests.buildNow();

      renderApp({ server, route: "/digests" });

      expect(await screen.findByText("作っています。")).toBeInTheDocument();
      expect(screen.queryByText(/できあがると表示されます/)).not.toBeInTheDocument();
      release();
      await server.digests.idle();
      await vi.advanceTimersByTimeAsync(5_500);
      expect(await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Made on schedule")).toBeInTheDocument();
    });
  });

  it("says that the digest asked for does not exist", async () => {
    const { server } = await twoDigests();
    renderApp({ server, route: "/digests/999" });

    expect(await screen.findByText("このダイジェストはありません。")).toBeInTheDocument();
    expect(await within(await screen.findByRole("navigation", { name: "過去のダイジェスト" })).findAllByRole("link")).toHaveLength(2);
  });
});

describe("marking the period of a digest as read on the digests page", () => {
  const toastWith = async (text: string) => (await screen.findByText(text, { selector: '[role="status"] > span' })).closest<HTMLElement>('[role="status"]')!;

  it("marks the unread articles of the period of the digest shown, and undoes it", async () => {
    const { server, morning, evening, tool } = await twoDigests();
    const { user } = renderApp({ server, route: "/digests" });
    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("Evening summary");

    await user.click(within(page()).getByRole("button", { name: "この期間の未読を既読にする" }));

    const status = await toastWith("2件を既読にしました");
    // The morning story belongs to the period of the digest before this one.
    expect([morning, evening, tool].map((id) => getArticle(server.db, id).isRead)).toEqual([false, true, true]);

    await user.click(within(status).getByRole("button", { name: "取り消す" }));
    await waitFor(() => expect([evening, tool].map((id) => getArticle(server.db, id).isRead)).toEqual([false, false]));
  });

  it("is not offered for a digest made of a list", async () => {
    const { server, script, morning } = await twoDigests();
    server.db.prepare("UPDATE articles SET starred = 1 WHERE id = ?").run(morning);
    server.clock.set("2026-03-01T20:00:00.000Z");
    script.say("List summary");
    expect(server.digests.buildFromList({ type: "starred" })).toBe("queued");
    await server.digests.idle();
    renderApp({ server, route: "/digests" });

    await within(await screen.findByRole("region", { name: "ダイジェスト" })).findByText("List summary");
    expect(within(page()).queryByRole("button", { name: "この期間の未読を既読にする" })).not.toBeInTheDocument();
  });
});
