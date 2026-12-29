# Tasks

## 1. 集中モード

- [x] 1.1 `focus-mode.test.tsx` にテストを先に書く。`f` での切り替え、ボタン、`j` での移動、記事を閉じたときの終了、`/` での終了、1ペインの幅と記事を開いていない間に出さないことを確かめる
- [x] 1.2 `focus-mode.ts` を作り、`ReaderPage.tsx`、`ArticleView.tsx`、`Shell.tsx` に集中モードを入れて、1.1のテストが通ることを確かめる
- [x] 1.3 `Shell.tsx` のキー操作の一覧と、`DESIGN.md` に集中モードの項を足す

## 2. 全体の確認

- [x] 2.1 `make verify` と `openspec validate add-focus-mode --strict` が通ることを確かめる
