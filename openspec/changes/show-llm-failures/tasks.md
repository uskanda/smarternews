# Tasks

## 1. 確かめる

- [x] 1.1 判定が失敗した実行の30時間後の実行で、障害の前に公開された記事が集まらないことを、パイプラインのテストの道具で再現する

## 2. 実行

- [x] 2.1 `collect.test.ts`に、タスクが全滅した実行の状態と、失敗のあとに遡る範囲のテストを足し、失敗を確かめる
- [x] 2.2 `run.ts`でタスクの種類ごとに応答を数え、状態を決める
- [x] 2.3 `db/runs.ts`に`lastGoodRunBeforeFailure`を足し、`run.ts`の期間に使う

## 3. プロバイダーの異常とダイジェストの失敗

- [x] 3.1 `llm/health.test.ts`を書き、失敗を確かめる
- [x] 3.2 `llm/health.ts`を書き、`api.ts`の型と`TaskRunner.describe`に異常を足す

## 4. API

- [x] 4.1 `auth.test.ts`、`settings-api.test.ts`、`digests-api.test.ts`にテストを足し、失敗を確かめる
- [x] 4.2 稼働の確認、プロバイダーの状況、ダイジェストの一覧の応答に足す
- [x] 4.3 `docs/api.md`に書き足す

## 5. 画面

- [x] 5.1 `labels.test.ts`、`shell.test.tsx`、Webとアプリの`digests.test.tsx`にテストを足し、失敗を確かめる
- [x] 5.2 `packages/client`に文を足し、Webの帯とダイジェストの画面、アプリの一覧とダイジェストの画面に表示を置く

## 6. 確かめる

- [x] 6.1 `openspec/glossary.yml`に「プロバイダーの異常」を足す
- [x] 6.2 `openspec validate show-llm-failures --strict`を通す
- [x] 6.3 模擬のLLMが401を返すサーバーを立て、帯とダイジェストの失敗の表示をブラウザーで確かめる
