import { screen, userEvent, within } from "@testing-library/react-native";
import { renderApp } from "../testing/app";
import { MINUTE } from "../testing/queries";
import { makeServer, type TestServer } from "../testing/server";

const HOUR = 60 * MINUTE;
const press = async (name: string | RegExp) => userEvent.setup().press(await screen.findByRole("button", { name }));

async function openDigestsFromDrawer() {
  await press("項目を開く");
  await press("ダイジェスト");
  await screen.findByRole("header", { name: "ダイジェスト" });
}

/** A digest at 07:00 and one at 19:00 on the server's day, the later one with a section on Security. */
async function twoDigests() {
  const server = await makeServer("2026-03-01T07:00:00.000Z");
  const security = await server.category("Security");
  const patched = await server.article(security.id, { title: "Patch released" });
  const deleted = await server.article(security.id, { title: "Gone" });
  const morning = await server.digest({ executiveSummary: "Morning overview." });
  await server.advance(12 * HOUR);
  const evening = await server.digest({
    executiveSummary: "Evening overview.",
    sections: [{ categoryId: security.id, categoryName: "Security", lines: [{ text: "A patch shipped.", articleIds: [patched, deleted] }] }],
  });
  await server.sql("DELETE FROM articles WHERE id = ?", deleted);
  return { server, morning, evening, patched };
}

async function pastList() {
  return within(await screen.findByTestId("digest-history"));
}

describe("the digests screen", () => {
  it("shows the latest digest from the drawer, with the past ones listed", async () => {
    const { server } = await twoDigests();
    await renderApp({ server });

    await openDigestsFromDrawer();

    expect(await screen.findByText("Evening overview.")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Security" })).toBeOnTheScreen();
    expect(screen.getByText("A patch shipped.")).toBeOnTheScreen();
    expect(screen.queryByText("Morning overview.")).toBeNull();
    const past = await pastList();
    expect(past.getAllByRole("button")).toHaveLength(2);
  });

  it("shows the period before the executive summary", async () => {
    const { server } = await twoDigests();
    await renderApp({ server, url: "/digests" });

    expect(await screen.findByText("2026年3月1日 13:00 〜 19:00")).toBeOnTheScreen();
  });

  it("shows a digest of a list with the label 一覧 and what it was made of, in place of its period", async () => {
    const { server } = await twoDigests();
    await server.advance(HOUR);
    await server.digest({ executiveSummary: "Of the starred.", trigger: "list", target: { type: "starred", label: "スター" } });
    await renderApp({ server, url: "/digests" });

    expect(await screen.findByText("Of the starred.")).toBeOnTheScreen();
    expect(screen.getByText("一覧・スター")).toBeOnTheScreen();
    expect(screen.queryByText(/〜/)).toBeNull();
    expect((await pastList()).getByText("一覧・スター・1件の記事から")).toBeOnTheScreen();
  });

  it("switches to a past digest that is pressed", async () => {
    const { server } = await twoDigests();
    await renderApp({ server, url: "/digests" });
    await screen.findByText("Evening overview.");

    await userEvent.setup().press((await pastList()).getByRole("button", { name: /7:00/ }));

    expect(await screen.findByText("Morning overview.")).toBeOnTheScreen();
    expect(screen.queryByText("Evening overview.")).toBeNull();
  });

  it("opens the digest it is given", async () => {
    const { server, morning } = await twoDigests();
    await renderApp({ server, url: `/digests?digestId=${morning}` });

    expect(await screen.findByText("Morning overview.")).toBeOnTheScreen();
  });

  it("lists the source articles still stored under a line, and opens one that is pressed", async () => {
    const { server } = await twoDigests();
    await renderApp({ server, url: "/digests" });
    await screen.findByText("Evening overview.");

    expect(screen.queryByText("Gone")).toBeNull();
    await press("Patch released");

    expect(await screen.findByRole("header", { name: "Patch released" })).toBeOnTheScreen();
  });

  it("makes the words that speak of an article open it, in the summary and in a line, and sets each paragraph apart", async () => {
    const server = await makeServer("2026-03-01T07:00:00.000Z");
    const security = await server.category("Security");
    const patched = await server.article(security.id, { title: "Patch released" });
    await server.digest({
      executiveSummary: "A fix shipped.\n\nTools got faster.",
      executiveLinks: [{ start: 2, end: 5, articleId: patched }],
      sections: [
        {
          categoryId: security.id,
          categoryName: "Security",
          lines: [{ text: "Update soon: the patch is out.", articleIds: [patched], links: [{ start: 13, end: 22, articleId: patched }] }],
        },
      ],
    });
    await renderApp({ server, url: "/digests" });

    expect(await screen.findByText("A fix shipped.")).toBeOnTheScreen();
    expect(screen.getByText("Tools got faster.")).toBeOnTheScreen();
    expect(screen.getByRole("link", { name: "the patch" })).toBeOnTheScreen();
    // A source the line links to in its text is not listed again below it.
    expect(screen.queryByRole("button", { name: "Patch released" })).toBeNull();
    await userEvent.setup().press(screen.getByRole("link", { name: "fix" }));

    expect(await screen.findByRole("header", { name: "Patch released" })).toBeOnTheScreen();
  });

  it("says there is no digest yet when there is none", async () => {
    const server: TestServer = await makeServer();
    await renderApp({ server });

    await openDigestsFromDrawer();

    expect(await screen.findByText("ダイジェストはまだありません。")).toBeOnTheScreen();
  });

  it("says when the latest digest could not be made and why", async () => {
    const { server } = await twoDigests();
    await server.advance(HOUR);
    await server.sql(
      "INSERT INTO llm_calls (task, provider, duration_ms, ok, error, created_at) VALUES ('digest', 'digest', 1, 0, 'the provider answered with HTTP status 401', ?)",
      server.now().toISOString(),
    );
    await renderApp({ server, url: "/digests" });

    expect(await screen.findByTestId("digest-failure")).toHaveTextContent(
      "2026年3月1日 20:00 のダイジェストは作れませんでした（the provider answered with HTTP status 401）。Webの画面の「いま作る」でやり直せます。",
    );
  });
});

describe("the warning of a failing provider", () => {
  async function failing(calls: number) {
    const server = await makeServer("2026-03-01T12:00:00.000Z");
    for (let minute = 1; minute <= calls; minute += 1) {
      await server.sql(
        "INSERT INTO llm_calls (task, provider, duration_ms, ok, error, created_at) VALUES ('judge', 'judge', 1, 0, 'the provider answered with HTTP status 401', ?)",
        `2026-03-01T11:0${minute}:00.000Z`,
      );
    }
    return server;
  }

  it("shows above the list once three calls in a row failed, with the reason", async () => {
    await renderApp({ server: await failing(3) });

    expect(await screen.findByTestId("provider-failure")).toHaveTextContent(
      /^LLMのプロバイダー「judge」の呼び出しが3回続けて失敗しています（the provider answered with HTTP status 401）。/,
    );
  });

  it("does not show while every provider answers", async () => {
    const { server } = await twoDigests();
    await renderApp({ server, url: "/digests" });
    await screen.findByText("Evening overview.");
    expect(screen.queryByTestId("provider-failure")).toBeNull();
  });
});
