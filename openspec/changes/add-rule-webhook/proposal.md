# Proposal

## Why

ルールは、新しく届いた配信記事に、スター、既読、通知、要約の依頼を行う。smarternewsの外には何も伝えられない。
障害の知らせをチャットに流す、特定の語の記事をメモに残す、といった自動化は、Inoreader、FreshRSS、Minifluxなどが、ルールやwebhookで受け持っている。
送り先への要求はサーバーが出すので、送り先を誰が決められるかが安全にかかわる。

## What Changes

- ルールの操作に `webhook` を足す。合った記事を、サーバーの設定ファイルで決めた1つの送り先へ、JSONで送る。
- 送り先は `config.yaml` の `webhook.url` に書く。APIと画面からは変えられない。
- `webhook.secretEnv` があれば、本文に署名を付ける。
- 送信は記事の保存と別に行い、失敗したら間をあけて4回まで試す。転送は追わない。
- `GET /webhook` で、送り先のホスト名、待ちと失敗の件数、直近の結果を返す。
- Webのルールの画面で、操作に「Webhookに送る」を足し、送り先と結果を出す。
- LLMは呼ばない。

## Capabilities

### New Capabilities

- `rule-webhook`：ルールが記事をWebhookへ送る。

### Modified Capabilities

- `web-settings`：ルールの画面にWebhookの操作と状態を足す。

## Impact

- `packages/core/src/db/migrations/049_rule_webhooks.sql`：`rules` に `webhook` の列、`webhook_deliveries` の表
- `packages/core/src/api.ts`、`packages/core/src/db/rules.ts`：操作 `webhook`
- `packages/core/src/db/webhooks.ts`、`packages/core/src/webhooks/worker.ts`（新規）：送る要求の保存と送信
- `packages/core/src/config.ts`：`webhook` の設定
- `apps/server/src/runtime.ts`、`apps/server/src/app.ts`：送信の処理の起動、`GET /webhook`
- `packages/client/src/api.ts`、`apps/web/src/settings/RuleForm.tsx`、`apps/web/src/settings/RulesPage.tsx`
- `docs/api.md`、`README.md`
