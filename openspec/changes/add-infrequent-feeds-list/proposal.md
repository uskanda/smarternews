# Proposal

## Why

更新の多い購読フィードが未読の一覧を埋めると、月に数回しか更新しない個人のブログなどの記事が埋もれる。
InoreaderやFeedbinなどのRSSリーダーは、更新の少ないフィードの記事だけを並べる一覧を持つ。
smarternewsは、購読フィードごとに直近30日の保存件数をすでに数えている。

## What Changes

- 記事の一覧のAPIに `infrequent=true` を足す。直近30日に保存した配信記事が5件以下の購読フィードの配信記事だけを返す。
- まとめて既読のAPIに `infrequent` を足す。その記事だけを既読にする。
- 件数のAPIに `infrequentUnread` を足す。
- Webの左のペインとアプリのドロワーに「更新の少ないフィード」を足す。「購読フィード」の下に置き、未読の数を出す。
- 件数だけで決め、LLMは呼ばない。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `http-api`：絞り込み、まとめて既読の範囲、件数を足す。
- `web-shell`：左のペインの項目を足す。
- `mobile-shell`：ドロワーの項目を足す。

## Impact

- `packages/core/src/api.ts`：`INFREQUENT_FEED_MAX`、`isInfrequentFeed`、スキーマ
- `packages/core/src/db/articles.ts`：一覧、まとめて既読、件数
- `packages/client/src/nav.ts`：項目と一覧の対応
- `apps/web/src/App.tsx`、`apps/web/src/reader/ReaderPage.tsx`、`apps/web/src/api/queries.ts`：経路、見出しと空のときの文、件数の先回りの更新
- `apps/mobile/src/reader/useReaderList.ts`、`apps/mobile/src/reader/ListScreen.tsx`：見出しと空のときの文
- `docs/api.md`
- DBのスキーマは変えない。
