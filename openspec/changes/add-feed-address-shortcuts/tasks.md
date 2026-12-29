# Tasks

## 1. URLから導くフィード

- [x] 1.1 `shortcuts.test.ts` に規則のテストを先に書く。対象のサイトの各形、対象でないページ、フィードそのもののURL、Webでないものを確かめる
- [x] 1.2 `shortcuts.ts` を作り、1.1のテストが通ることを確かめる
- [x] 1.3 `discover.test.ts` に、ページを読まずに返すこと、導いたフィードが読めないときにページを読むこと、正規のURLからの導きのテストを足し、`discover.ts` を直して通ることを確かめる

## 2. 全体の確認

- [x] 2.1 `make verify` と `openspec validate add-feed-address-shortcuts --strict` が通ることを確かめる
