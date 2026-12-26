# Tasks

## 1. 注意の項目とAPI

- [x] 1.1 `packages/core/src/runs/attention.ts` に、外れが3件以上たまったトピックの項目を足す。条件、鍵、確認のあとの扱いを `attention.test.ts` で確かめる
- [x] 1.2 `packages/core/src/db/misses.ts` に外れの一覧を足し、`GET /api/v1/topics/:id/misses` で返す。`misses.test.ts` と `apps/server/src/articles.test.ts` で確かめる
- [x] 1.3 `packages/client` に、項目の文とリンク、外れの一覧の呼び出しを足す。`attention.test.ts` で確かめる
- [x] 1.4 `docs/api.md` と用語集を直す

## 2. Webの画面

- [x] 2.1 知らせに2つめの操作を足し、外れの印の知らせから「トピックを見直す」でトピックの編集へ進めるようにする。`apps/web/src/reader/reader.test.tsx` で確かめる
- [x] 2.2 カテゴリの編集の画面に、外れの記事の一覧を開く操作を足す。`apps/web/src/settings/settings.test.tsx` で確かめる
- [x] 2.3 実行履歴の注意の区画に、外れの項目と「トピックを見直す」のリンクを出す。外れの印の変更で、注意の件数を読み直す。`apps/web/src/runs/runs.test.tsx` で確かめる

## 3. 全体の確認

- [x] 3.1 `make verify` を通す
- [x] 3.2 `openspec validate lead-misses-to-topic-review --strict` を通す
