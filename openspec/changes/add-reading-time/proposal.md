# Proposal

## Why

記事を開いたとき、読み終えるまでの長さは、スクロールしてみるまで分からない。
全文を取得した配信記事には、数十分かかるものがある。朝の時間の中で、いま読むかあとに回すかを決める手がかりがない。
MinifluxとReadwise Readerは、記事ごとに読む時間の目安を出す。

## What Changes

- 本文の画面の、配信元と日時の並びに、「読む目安 約N分」を足す。
- 目安は、表示している本文の文字数と語数から、画面が計算する。日本語と中国語は1分あたり500文字、ほかは1分あたり230語で数える。
- 目安が2分に満たない記事では、何も出さない。
- 一覧の行には出さない。
- APIとサーバーは変えない。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `web-reader`：本文の画面の読む時間の目安の要件を足す。
- `mobile-reader`：本文の画面の読む時間の目安の要件を足す。

## Impact

- `packages/client/src/reading-time.ts`（新規）：目安の計算と文言
- `apps/web/src/reader/ArticleView.tsx`、`apps/mobile/src/reader/ArticlePage.tsx`：目安の表示
