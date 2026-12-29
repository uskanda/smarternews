import { ARTICLE_QUESTION_MAX_CHARS, type ArticleAnswer } from "@smarternews/core/api";
import { ApiError } from "@smarternews/client";
import { useState, type FormEvent, type ReactNode } from "react";
import { useApp } from "../app/context.ts";
import { Button, ErrorNotice, Field } from "../ui/controls.tsx";

const REFUSED: Record<Exclude<ArticleAnswer["status"], "answered">, string> = {
  limit: "今日の質問の上限に達したため、答えられません。",
  day: "今日のLLMの呼び出しの上限に達したため、答えられません。",
  budget: "月の予算に達したため、答えられません。",
};

type State =
  | { kind: "idle" }
  | { kind: "asking"; question: string }
  | { kind: "answered"; question: string; answer: string; truncated: boolean }
  | { kind: "refused"; status: keyof typeof REFUSED }
  | { kind: "failed"; error: unknown };

/**
 * A question about the open article, answered by a model from what the article says. Asked only when the reader
 * sends it: one call for one question. The answer lives on this screen and is saved nowhere.
 */
export function ArticleQuestion({ articleId }: { articleId: number }) {
  const { api } = useApp();
  const [question, setQuestion] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const asking = state.kind === "asking";
  const { said, after } = parts(state);

  async function ask(event: FormEvent) {
    event.preventDefault();
    const asked = question.trim();
    if (asked === "" || asking) return;
    setState({ kind: "asking", question: asked });
    try {
      const result = await api.askArticle(articleId, asked);
      setState(
        result.status === "answered"
          ? { kind: "answered", question: asked, answer: result.answer ?? "", truncated: result.truncated }
          : { kind: "refused", status: result.status },
      );
    } catch (caught) {
      setState({ kind: "failed", error: caught });
    }
  }

  return (
    // No heading of its own: the label of the field says what the section is, and the outline of the pane stays the
    // article's.
    <section aria-label="記事への質問" className="flex flex-col gap-sm">
      <form onSubmit={(event) => void ask(event)} className="flex flex-col gap-sm">
        <Field
          label="この記事について聞きたいこと"
          hint="記事に書かれていることだけをもとに、LLMが答えます。押すたびにLLMを1回呼びます。質問と回答は保存しません。"
          value={question}
          maxLength={ARTICLE_QUESTION_MAX_CHARS}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <div>
          <Button type="submit" disabled={asking || question.trim() === ""}>
            質問する
          </Button>
        </div>
      </form>
      {/* There from the moment the question is sent, saying that it waits, so that the answer that comes into it is
          read out. Not there before: an article pane holds other statuses, and an empty one says nothing. */}
      {state.kind === "idle" ? null : (
        <div role="status" className={said ? undefined : "sr-only"}>
          {said}
        </div>
      )}
      {after}
    </section>
  );
}

/** What the status reads out, and what comes after it. */
function parts(state: State): { said?: ReactNode; after?: ReactNode } {
  if (state.kind === "idle") return {};
  if (state.kind === "asking") return { said: <p className="type-body-md text-on-surface-muted">答えを作っています…</p> };
  if (state.kind === "refused") return { said: <p className="type-body-md text-warning">{REFUSED[state.status]}</p> };
  if (state.kind === "failed") {
    // An error notice is read out as an alert already.
    return state.error instanceof ApiError && state.error.kind === "unavailable"
      ? { said: <p className="type-body-md text-error">答えられませんでした。時間をおいて、もう一度試してください。</p> }
      : { after: <ErrorNotice error={state.error} /> };
  }
  return {
    // Text a model wrote: shown as plain words, never as markup, and marked as the model's by its heading.
    said: (
      <div className="flex flex-col gap-xs border-l-4 border-outline-strong pl-md">
        <h4 className="type-label-sm text-on-surface-muted">AIによる回答</h4>
        <p className="break-words type-label-sm text-on-surface-muted">質問：{state.question}</p>
        <p className="break-words whitespace-pre-line type-body-md">{state.answer}</p>
        <p className="type-label-sm text-on-surface-muted">
          {state.truncated ? "記事が長いため、はじめの部分だけをもとにした回答です。" : "この記事の内容だけをもとにした回答です。"}
          正しいかどうかは、記事で確かめてください。
        </p>
      </div>
    ),
  };
}
