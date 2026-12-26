# Tasks

## 1. 保存の形

- [x] 1.1 `database.test.ts` で確かめる移行048を足す。`digests` に `opened_at`、全体設定に `default_sort` を足し、`list_views` を作り直して並び順を空にできるようにする。すでにあるダイジェストが開いたものになることと、新しい順の行が既定に従う行になることを確かめる

## 2. サーバー

- [x] 2.1 全体設定に `defaultSort` を足し、表示の設定が既定の並び順に従うようにする。`list-views.test.ts`、`settings.test.ts`、`list-views-api.test.ts` で確かめる
- [x] 2.2 設定ファイルで既定の並び順を書き出し、読み込む。`settings-file.test.ts` で往復を確かめる
- [x] 2.3 ダイジェストを開いた記録と、期間の未読の既読を足す。対象の条件、残す記事、一覧のダイジェストの拒否を `digests.test.ts` と `digests-api.test.ts` で確かめる

## 3. 共有の処理

- [x] 3.1 `packages/client` に2つのAPIの呼び出しを足し、`listSortOf` と `withViewChange` が既定の並び順を受けるようにする。`nav.test.ts` と `api.test.ts` で確かめる
- [x] 3.2 Androidアプリの一覧が、表示の設定を持たない項目を既定の並び順で表示するようにする

## 4. Webの画面

- [x] 4.1 「未読」の先頭に最新のダイジェストを置き、折りたたみ、根拠の記事、期間の既読と取り消しを足す。`latest-digest.test.tsx` で確かめる
- [x] 4.2 ダイジェストの画面に期間の既読を足し、表示したダイジェストを開いたものとして記録する。`digests.test.tsx` で確かめる
- [x] 4.3 左のペインの「ダイジェスト」に「新着」の印を出す。`latest-digest.test.tsx` で確かめる
- [x] 4.4 設定の画面に既定の並び順の欄を足す。`settings.test.tsx` で確かめる

## 5. 文書

- [x] 5.1 `docs/api.md`、`README.md`、`README.ja.md`、`DESIGN.md`、`openspec/glossary.yml` に、新しい操作、設定、画面の部品、用語を書く

## 6. 仕上げ

- [x] 6.1 `make verify` を通し、`openspec validate link-digest-to-unread --strict` を通す
