# Proposal

## Why

記事が増えると、読む操作が遅くなる。記事4万件と保存した検索4件の合成データでは、`j`を押してから次の記事の本文が届くまでの中央値が約0.8秒だった。Web UIの監査で見つかった。原因は3つが重なっている。

- 画面は、既読やスターを1件変えるたびに件数を取り直す。
- 件数の集計は、保存した検索1件ごとに検索の索引を1回たどる。
- サーバーはAPIの応答と同じスレッドで、取得したページの本文の取り出しとMarkdownへの書き換えを行う。大きなページでは、その間ほかの応答が止まる。

## What Changes

- Webの画面は、既読とスターを変えたとき、左ペインの件数を画面の側で増減する。サーバーから件数を取り直すのは、最後の変更から3秒たってからの1回にする。
- サーバーは、保存した検索ごとに、語を含む記事を覚えておく。検索の索引が変わるまで、未読の件数はその記事だけを数える。件数の値は今までと変わらない。
- サーバーは、取得したページの本文の取り出しを、別のスレッドで行う。全文では、Markdownへの書き換えも同じスレッドで行う。1ページに30秒を超えてかかったときは、本文を取り出せなかったページとして扱う。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `web-reader`: 既読とスターを変えたときの件数の表示と、取り直しの時機の要件を足す
- `http-api`: 保存した検索の未読の件数が、覚えた結果を使っても検索の結果と一致する要件を足す
- `feed-subscriptions`: ページの本文の取り出しがAPIの応答を止めない要件と、時間のかかりすぎるページの扱いを足す

## Impact

- `apps/web/src/api/queries.ts`（`useArticleFlags`）とそのテスト`apps/web/src/reader/reader.test.tsx`
- `packages/core/src/db/articles.ts`（`getCounts`の保存した検索の件数）とそのテスト
- `packages/core/src/sources/extract-thread.ts`と`extract-worker.ts`（新規）、呼び出し側の`pipeline/run.ts`、`sources/llm-search.ts`、`feeds/full-content.ts`、`feeds/summarize.ts`、`feeds/content-preview.ts`
- APIの形とDBの定義は変わらない。Androidアプリは変えない
