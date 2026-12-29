# Tasks

## 1. API

- [x] 1.1 `apps/server/src/infrequent-feeds.test.ts` に、一覧、未読との組み合わせ、時間がたって入ること、まとめて既読、件数、拒む組み合わせのテストを先に書く
- [x] 1.2 `packages/core/src/api.ts` と `packages/core/src/db/articles.ts` を直し、1.1のテストが通ることを確かめる
- [x] 1.3 `docs/api.md` に `infrequent` と `infrequentUnread` を足す

## 2. 画面

- [x] 2.1 `packages/client/src/nav.test.ts` に項目と一覧の対応のテストを足し、`nav.ts` を直す
- [x] 2.2 `apps/web/src/reader/infrequent-feeds.test.tsx` に、項目、一覧、未読の数、まとめて既読、空のときの文のテストを書き、Webを直す
- [x] 2.3 アプリのドロワーのテストを直し、見出しと空のときの文を足す

## 3. 全体の確認

- [ ] 3.1 `make verify` と `openspec validate add-infrequent-feeds-list --strict` が通ることを確かめる
