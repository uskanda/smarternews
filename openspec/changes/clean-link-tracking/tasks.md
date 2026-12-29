# Tasks

## 1. 本文のリンクの追跡用のパラメーターの除去

- [x] 1.1 `rewrite.test.ts` と `link-tracking.test.ts` にテストを先に書く。取り除くこと、残すパラメーターと断片、文字を変えないこと、画像とほかの方式を変えないこと、保存した内容を変えないことを確かめる
- [x] 1.2 `url.ts` に取り除く関数を足し、`rewrite.ts` で応答の内容、全文、訳に適用して、1.1のテストが通ることを確かめる

## 2. 全体の確認

- [x] 2.1 `make verify` と `openspec validate clean-link-tracking --strict` が通ることを確かめる
