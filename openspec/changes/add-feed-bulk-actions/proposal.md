# Proposal

## Why

購読フィードの設定は、1件ずつ編集の欄を開いて変える。
OPMLで数十件を取り込んだあとにカテゴリへ振り分けるときや、翻訳をまとめて入れるときに、件数の分だけ同じ操作を繰り返すことになる。
FreshRSSやInoreaderは、購読の管理の画面で複数のフィードを選び、まとめて移動や解除ができる。

## What Changes

- 設定の購読フィードの一覧の各行に、選ぶためのチェックを足す。「すべて選ぶ」も足す。
- 1件以上を選ぶと、選んだ件数と、まとめて行う操作のメニューを出す。
- 操作は、カテゴリの移動、取得の一時停止と再開、自動の要約、翻訳、全文の取得の入り切り、登録の解除とする。
- 登録の解除は、対象の名前と、消える記事の数を示して確かめてから行う。
- 一部ができなかったときは、件数を伝え、できなかったフィードを選んだままにする。
- サーバーとAPIは変えない。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `web-settings`：購読フィードの一括操作の要件を足す。

## Impact

- `apps/web/src/settings/FeedBulkActions.tsx`（新規）：操作のメニュー、実行、確認
- `apps/web/src/settings/FeedsPage.tsx`：行のチェック、「すべて選ぶ」、選択の状態
- `apps/web/src/settings/feeds-bulk.test.tsx`（新規）
