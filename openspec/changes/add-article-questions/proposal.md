# Proposal

## Why

長い記事や外国語の記事で、知りたい1点だけを確かめたいことがある。全体を読み直すか、要約に書かれているのを期待するしかない。
ほかのRSSリーダーには、開いた記事についてAIに質問できるものがある。smarternews はLLMのプロバイダーをすでに持っているので、タスクを1つ足せば同じことができる。

## What Changes

- LLMのタスク `answerQuestion` を足す。1つの記事と1つの質問を受け、記事に書かれていることだけで答える。
- `POST /api/v1/articles/:id/questions` を足す。質問を受けてタスクを1回呼び、回答を返す。何も保存しない。
- 1日の上限 `limits.articleQuestionsPerDay`（既定30回、0で停止）を足す。呼び出しは、1日あたりの呼び出し回数の上限と月の予算にも数える。
- Webの記事の画面に「記事への質問」の節を足す。質問を書いて「質問する」を押すと、「AIによる回答」が出る。
- 質問しないかぎり、LLMは呼ばない。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `llm-tasks`: 記事への質問のタスクと、その上限を足す。
- `http-api`: 記事への質問の操作を足す。
- `web-reader`: 記事の画面に、質問の節を足す。

## Impact

- `packages/core`: `llm/tasks.ts`、`llm/runner.ts`、`config.ts`、`api.ts`、`pipeline/question.ts`
- `apps/server`: `app.ts`、`runtime.ts`
- `packages/client`: `api.ts`、`labels.ts`
- `apps/web`: `reader/ArticleQuestion.tsx`、`reader/ArticleView.tsx`
- 文書: `README.md`、`docs/api.md`、`docs/providers.md`、`examples/config.example.yaml`
- データベースの変更はない。Androidのアプリは変えない。
