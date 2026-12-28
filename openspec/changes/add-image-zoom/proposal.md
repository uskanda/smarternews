# Proposal

## Why

配信記事の本文の画像は、本文のペインの幅までしか大きくならない。3つのペインを並べた画面では、図や画面の写しの細かい文字が読めない。
読むには、元のページを開いて画像を探すしかない。
ReederやInoreaderは、画像を押すと画面いっぱいに表示する。

## What Changes

- 配信記事の本文の画像と添付の画像を押すと、その画像を画面いっぱいに表示する。
- 画像は、本文と同じ中継のURLから読む。画面に収まる範囲で、元の大きさまで表示する。
- Escape、「閉じる」のボタン、画面のどこかを押すことで閉じる。閉じると、フォーカスは本文の画像へ戻る。
- キーボードでは、画像にフォーカスを移してEnterかSpaceで開く。
- リンクの中の画像は、これまでどおりリンク先を開く。
- 生成記事の本文には画像を出さないので、変わらない。
- APIとサーバーは変えない。Androidアプリには手を入れない。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `web-reader`：配信記事の画像の拡大の要件を足す。

## Impact

- `apps/web/src/reader/Markdown.tsx`：画像を囲むボタンと、拡大した表示
- `apps/web/src/reader/Attachments.tsx`：リンクのない添付の画像を拡大できるようにする
- `apps/web/src/styles/app.css`：画像を囲むボタンの見た目
- `DESIGN.md`：拡大した表示の項
