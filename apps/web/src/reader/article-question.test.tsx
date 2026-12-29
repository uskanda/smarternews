import { insertFeed } from "@smarternews/core";
import { seedFeedArticle } from "@smarternews/core/testing";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeServer, renderApp } from "../testing/harness.tsx";

const answer = { answerable: true, answer: "約2倍です。\n<b>太字</b>ではありません。" };

function seeded(options: Parameters<typeof makeServer>[1] = {}) {
  const server = makeServer("2026-03-01T12:00:00.000Z", { answerQuestion: () => answer, ...options });
  const feed = insertFeed(server.db, { url: "https://blog.example.org/feed.xml", title: "Blog", categoryId: null }, server.clock);
  const first = seedFeedArticle(server.db, feed.id, { title: "Rust release", at: "2026-03-01T10:00:00.000Z" });
  const second = seedFeedArticle(server.db, feed.id, { title: "Go release", at: "2026-03-01T09:00:00.000Z" });
  return { server, first, second };
}

const section = () => screen.getByRole("region", { name: "記事への質問" });
const field = () => within(section()).getByRole("textbox", { name: "この記事について聞きたいこと" });
const send = () => within(section()).getByRole("button", { name: "質問する" });

describe("a question about the open article", () => {
  it("is sent only when the reader presses the button, and shows the answer as the model's plain words", async () => {
    const { server, first } = seeded();
    const { user } = renderApp({ server, route: `/feeds/${first}` });
    await screen.findByRole("heading", { name: "Rust release" });

    expect(send()).toBeDisabled();
    expect(within(section()).queryByRole("status")).not.toBeInTheDocument();
    expect(server.llmRequests.answerQuestion).toHaveLength(0);
    await user.type(field(), "どれくらい速い？");
    await user.click(send());

    expect(await within(section()).findByRole("heading", { name: "AIによる回答" })).toBeInTheDocument();
    const status = within(section()).getByRole("status");
    expect(status).toHaveTextContent("質問：どれくらい速い？");
    expect(status).toHaveTextContent("<b>太字</b>ではありません。");
    expect(status.querySelector("b")).toBeNull();
    expect(status).toHaveTextContent("この記事の内容だけをもとにした回答です。正しいかどうかは、記事で確かめてください。");
    expect(server.llmRequests.answerQuestion).toHaveLength(1);
    expect(server.llmRequests.answerQuestion[0]!.prompt).toContain("どれくらい速い？");
  });

  it("does not keep the question or the answer for the next article", async () => {
    const { server, first } = seeded();
    const { user } = renderApp({ server, route: `/feeds/${first}` });
    await screen.findByRole("heading", { name: "Rust release" });
    await user.type(field(), "要点は？");
    await user.click(send());
    await within(section()).findByRole("heading", { name: "AIによる回答" });

    await user.click(within(screen.getByRole("region", { name: "記事の一覧" })).getByRole("link", { name: /Go release/ }));
    await screen.findByRole("heading", { name: "Go release" });

    await waitFor(() => expect(field()).toHaveValue(""));
    expect(within(section()).queryByRole("heading", { name: "AIによる回答" })).not.toBeInTheDocument();
  });

  it("says why when an allowance is used up, and that it failed when the model gave nothing", async () => {
    const limited = seeded({ articleQuestionsPerDay: 0 });
    const first = renderApp({ server: limited.server, route: `/feeds/${limited.first}` });
    await screen.findByRole("heading", { name: "Rust release" });
    await first.user.type(field(), "要点は？");
    await first.user.click(send());
    expect(await within(section()).findByText("今日の質問の上限に達したため、答えられません。")).toBeInTheDocument();
    expect(limited.server.llmRequests.answerQuestion).toHaveLength(0);
    first.unmount();

    const failing = seeded({ answerQuestion: () => ({ answerable: true, answer: "" }) });
    const second = renderApp({ server: failing.server, route: `/feeds/${failing.first}` });
    await screen.findByRole("heading", { name: "Rust release" });
    await second.user.type(field(), "要点は？");
    await second.user.click(send());
    expect(await within(section()).findByText("答えられませんでした。時間をおいて、もう一度試してください。")).toBeInTheDocument();
  });
});
