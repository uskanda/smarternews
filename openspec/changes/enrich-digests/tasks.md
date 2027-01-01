# Tasks

## 1. 保存の形

- [x] 1.1 移行051で、`digests` に `executive_links` を足す。すでにあるダイジェストがリンクを持たないことを `database.test.ts` で確かめる

## 2. サーバー

- [x] 2.1 ダイジェストのタスクのプロンプトと出力の上限を変える。`tasks.test.ts` で確かめる
- [x] 2.2 リンクの印を取り除いて位置にする処理を足し、保存と読み出しに通す。`links.test.ts`、`worker.test.ts`、`digests.test.ts`、`digests-api.test.ts` で確かめる

## 3. 共有の処理

- [x] 3.1 `packages/client` に、文章と位置から段落と語句の並びを作る関数を足す。`digest.test.ts` で確かめる

## 4. 画面

- [x] 4.1 Webのダイジェストで、段落を分け、語句をリンクにする。`digests.test.tsx` で確かめる
- [x] 4.2 Androidアプリのダイジェストで、段落を分け、語句を押せるようにする。`digests.test.tsx` で確かめる

## 5. 文書

- [x] 5.1 `docs/api.md` と `openspec/glossary.yml` に、応答の項目と用語を書く

## 6. 仕上げ

- [x] 6.1 `make verify` を通し、`openspec validate enrich-digests --strict` を通す
