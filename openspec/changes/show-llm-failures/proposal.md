# Proposal

## Why

LLMのプロバイダーがすべての呼び出しに失敗しても、定時の実行は「一部失敗」で終わる。やり直しは始まらず、注意の項目も出ない。読む画面には何も出ないので、利用者は記事が増えないことでしか気付けない。ダイジェストの失敗はサーバーの標準エラーに出るだけで、画面には何も起きない。障害が1日を超えると、その間のニュースは復旧のあとも集まらない。

## What Changes

- 頼んだのに1回も応答がなかったタスクがあり、記事が1件もできなかった実行を「失敗」にする。今あるやり直しと注意の項目に乗る
- プロバイダーごとに、直近の呼び出しが3回以上続けて応答なしで終わったことを「プロバイダーの異常」として、プロバイダーの状況のAPIで返す。LLMは呼ばず、何も保存しない
- Webの全ページの上部の帯と、Androidアプリの記事の一覧とダイジェストの画面で、プロバイダーの異常を理由と一緒に知らせる
- 最後のダイジェストが作れなかったことと理由を、ダイジェストの一覧のAPIで返し、Webとアプリのダイジェストの画面に出す
- 稼働の確認に、最後に成功した実行の時刻と、プロバイダーの異常の有無を足す
- 失敗か上限での停止のあとのニュースの実行は、最後に成功した実行の開始まで、最大7日遡って集める
- `add-run-attention`のgrillingの「画面の上部の帯は置かない」「Androidアプリでは出さない」を、プロバイダーの異常に限って決め直す

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `runs`：実行の状態の決め方と、失敗のあとの実行が遡る範囲
- `http-api`：稼働の確認、プロバイダーの状況、ダイジェストの一覧
- `web-shell`：プロバイダーの異常の帯
- `digests`：作れなかったダイジェストの表示
- `mobile-reader`：プロバイダーの異常と、作れなかったダイジェストの表示

## Impact

- `packages/core`：`pipeline/run.ts`、`db/runs.ts`、`llm/runner.ts`、`api.ts`の型、新しい`llm/health.ts`。移行はない
- `apps/server`：`GET /api/v1/health`、`GET /api/v1/providers`、`GET /api/v1/digests`の応答
- `packages/client`：帯とダイジェストの失敗の文
- `apps/web`：`Shell.tsx`の帯、`DigestPage.tsx`
- `apps/mobile`：`ListScreen.tsx`、`DigestsScreen.tsx`、新しい`ProviderFailure.tsx`
- `docs/api.md`
- 判定が全滅した実行は、これまでの「一部失敗」ではなく「失敗」になり、10分、30分、90分後にやり直される
