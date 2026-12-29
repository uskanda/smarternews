# Tasks

## 1. タスクとサーバー

- [x] 1.1 `apps/server/src/article-questions-api.test.ts` に、回答、記事にない質問、全文と切り詰め、囲みの保護、上限、不正な質問、失敗のテストを書く
- [x] 1.2 `llm/tasks.ts` に `answerQuestion` を足し、`tasks.test.ts` で入力と出力を確かめる
- [x] 1.3 `llm/runner.ts` と `config.ts` に1日の上限と割り当てを足し、`config.test.ts` で確かめる
- [x] 1.4 `pipeline/question.ts` と `POST /articles/:id/questions` を実装し、1.1のテストが通ることを確かめる

## 2. 画面と文書

- [x] 2.1 `apps/web/src/reader/article-question.test.tsx` に、質問と回答、次の記事、上限と失敗のテストを書く
- [x] 2.2 `ArticleQuestion.tsx` を作り、`ArticleView.tsx` に置き、2.1のテストが通ることを確かめる
- [x] 2.3 `README.md`、`docs/api.md`、`docs/providers.md`、`examples/config.example.yaml` に書く

## 3. 全体の確認

- [ ] 3.1 `make verify` と `openspec validate add-article-questions --strict` が通ることを確かめる
