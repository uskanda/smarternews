# Tasks

## 1. 選んだ記事より上の一括の既読

- [x] 1.1 `mark-above.test.tsx` にテストを先に書く。メニューの項目の出し分け、対象の行、行を残すこと、取り消し、`Shift+M`、上に未読がないときの知らせ、失敗のときの表示、出さない一覧を確かめる
- [x] 1.2 `MarkOlderMenu.tsx` に項目を足し、`ReaderPage.tsx` に上の行を既読にする処理、取り消し、キーを足して、1.1のテストが通ることを確かめる
- [x] 1.3 `Shell.tsx` のキー操作の一覧と、`DESIGN.md` のメニューの項を直す

## 2. 全体の確認

- [x] 2.1 `make verify` と `openspec validate mark-above-read --strict` が通ることを確かめる
