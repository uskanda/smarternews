# Tasks

## 1. サーバー

- [x] 1.1 `apps/server/src/webhook.test.ts` に、送信、内容、署名、やり直し、転送、送り先がないとき、古い要求、APIで変えられないこと、設定の読み込みのテストを先に書く
- [x] 1.2 移行 `049_rule_webhooks.sql` を作り、既存のルールが残ることを `db/webhooks.test.ts` で確かめる
- [x] 1.3 操作 `webhook`、`db/webhooks.ts`、`webhooks/worker.ts`、`config.ts` の設定を実装し、1.1のテストが通ることを確かめる
- [x] 1.4 `runtime.ts` で送信の処理を起動し、`GET /webhook` を足す

## 2. 画面と文書

- [x] 2.1 `rules-webhook.test.tsx` に、操作の説明と、Webhookの節のテストを先に書く
- [x] 2.2 `RuleForm.tsx` と `RulesPage.tsx` を直し、2.1のテストが通ることを確かめる
- [x] 2.3 `docs/api.md` と `README.md` に書く

## 3. 全体の確認

- [ ] 3.1 `make verify` と `openspec validate add-rule-webhook --strict` が通ることを確かめる
