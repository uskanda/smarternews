# Tasks

## 1. 設定のページ

- [x] 1.1 `apps/web/src/settings/layout.tsx` に、3つのページへのリンクと区画へのリンクを持つ上部を置く
- [x] 1.2 この端末の設定、アプリの接続、トークンを `DevicePage.tsx` へ、プロバイダーと利用量を `OperationsPage.tsx` へ移し、`/settings/device` と `/settings/operations` で開けるようにする
- [x] 1.3 分ける前のアドレスを、区画の移った先のページへ送る
- [x] 1.4 `apps/web/src/settings/settings.test.tsx` と `apps/web/src/runs/runs.test.tsx` で確かめる

## 2. 左のペインと実行履歴

- [x] 2.1 左のペインの「管理」を、スクロールする領域の外の下端に置く。`apps/web/src/shell/shell.test.tsx` で確かめる
- [x] 2.2 上部の警告のリンクの先を「運用」のページにし、名前を「プロバイダーの状態」にする
- [x] 2.3 実行履歴の見出しの横に「プロバイダーと利用量」のリンクを置く

## 3. 全体の確認

- [x] 3.1 `make verify` を通す
- [x] 3.2 `openspec validate split-settings-pages --strict` を通す
