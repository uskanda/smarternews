# Proposal

## Why

配信記事のURLは、保存のときに追跡用のパラメーターを取り除いている。本文の中のリンクは、配信元が書いたままである。
本文のリンクを開くと、`utm_source` や `fbclid` が相手のサイトに渡り、どの配信から来た読み手かが伝わる。
Minifluxは、こうしたパラメーターを取り除いて表示する。

## What Changes

- APIが配信記事の内容、全文、訳を返すとき、その中のリンクのURLから追跡用のパラメーターを取り除く。
- 取り除くのは、候補のURLの正規化と同じ一覧のパラメーターである。ほかのパラメーターと断片は残す。
- 保存した内容は変えない。書き換えられた項目の検出、フィルターの判定、検索は、これまでどおり配信された内容を見る。
- WebとAndroidアプリは変えない。応答をそのまま表示する。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `http-api`：本文のリンクの追跡用のパラメーターを取り除く要件を足す。

## Impact

- `packages/core/src/fetch/url.ts`：URLから追跡用のパラメーターだけを取り除く関数
- `packages/core/src/images/rewrite.ts`：応答の内容、全文、訳のリンクに適用する
- DBと保存の処理：変えない
