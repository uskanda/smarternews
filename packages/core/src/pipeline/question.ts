// An answer to a question a reader asks about one article, asked of the model only when the reader asks. It reads
// the article's own text and nothing else; it stores nothing but the record of the model call.
import { ARTICLE_QUESTION_TEXT_CHARS, type ArticleAnswer } from "../api.ts";
import type { Clock } from "../clock.ts";
import { getArticle } from "../db/articles.ts";
import type { Database } from "../db/database.ts";
import { getSettings } from "../db/settings.ts";
import { DomainError } from "../errors.ts";
import { LlmLimitError, TaskFailedError, type TaskRunner } from "../llm/runner.ts";

export interface ArticleQuestionDeps {
  db: Database;
  clock: Clock;
  runner: TaskRunner;
}

const NOT_ASKED = { answer: null, answerable: false, truncated: false } as const;

/**
 * The answer to `question` about the article, from one call of the task. Not asked of the model, and answered
 * with the reason, when an allowance is used up. A failed task is refused as unavailable. The article must exist.
 * The model is given the full content of a feed article when the server has it, otherwise what the feed delivered
 * or, for a generated article, what the model wrote.
 */
export async function answerArticleQuestion(deps: ArticleQuestionDeps, articleId: number, question: string): Promise<ArticleAnswer> {
  const { db, runner } = deps;
  const article = getArticle(db, articleId);
  const blocked = runner.questionBlocked();
  if (blocked !== null) return { status: blocked, ...NOT_ASKED };

  const chars = [...(article.fullContent?.body ?? article.body)];
  const truncated = chars.length > ARTICLE_QUESTION_TEXT_CHARS;
  try {
    // A budget of its own: a question belongs to no run.
    const output = await runner.run(
      "answerQuestion",
      {
        question,
        outputLanguage: getSettings(db).outputLanguage,
        article: { title: article.title, url: article.primaryUrl, text: truncated ? chars.slice(0, ARTICLE_QUESTION_TEXT_CHARS).join("") : chars.join("") },
      },
      { runId: null, calls: 0 },
    );
    return { status: "answered", answer: output.answer, answerable: output.answerable, truncated };
  } catch (error) {
    // Only a second attempt can run into an allowance here: the first was checked above.
    if (error instanceof LlmLimitError) return { status: error.scope === "budget" ? "budget" : (runner.questionBlocked() ?? "day"), ...NOT_ASKED };
    if (error instanceof TaskFailedError) throw new DomainError("unavailable", `no answer could be had: ${error.message}`);
    throw error;
  }
}
