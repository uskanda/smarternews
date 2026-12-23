# Tasks

## 1. 左のペインと引き出し

- [x] 1.1 `styles/app.css` の `.nav-child` の字下げを詰め、`Shell.tsx` でカテゴリの下の「AI生成」にも空のアイコンの枠を置く。`feeds.test.tsx` で枠を確かめる
- [x] 1.2 `scripts/design-tokens.ts` で `--spacing-drawer` を `nav-max` から作り、`design-tokens.test.ts` を直す。`DESIGN.md` の引き出しと字下げの記述を直す

## 2. 一覧の上部

- [x] 2.1 `reader/ViewMenu.tsx` を足し、並び順、形式、切り替えを1つのメニューにする。`SortMenu.tsx` と `ChoiceMenu.tsx` を消す
- [x] 2.2 `ReaderPage.tsx` の一覧の上部を1行にし、ボタンの文字を短くする。その一覧だけの操作の行は、操作のない一覧で出さない
- [x] 2.3 重要度4以上で絞り込んでいる間の知らせと、解除の操作を足す
- [x] 2.4 `testing/harness.tsx` にメニューを操作する関数を足し、切り替えとメニューを使うテストを直す。`reader.test.tsx` に上部と知らせのテストを足す

## 3. 行の名前

- [x] 3.1 `ArticleRow.tsx` で名前を省けるようにし、1つの購読フィードの一覧と、1つのカテゴリの「AI生成」の一覧で省く。`feeds.test.tsx` で「標準」と「タイトルのみ」を確かめる

## 4. 全体の確認

- [x] 4.1 作業用のデータで画面を起動し、1440×900と幅390pxで寸法を確かめる
- [x] 4.2 `openspec validate tighten-list-header-and-nav --strict` が通り、テスト、型の検査、lint、ビルドが通ることを確かめる
