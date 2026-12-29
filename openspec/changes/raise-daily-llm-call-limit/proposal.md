# Proposal

## Why

記事への質問を足したとき、1日あたりの呼び出し回数の上限の既定（380回）を上げなかった。質問を上限の30回まで使った日は、実行に使える回数がその分だけ減る。
利用者がレビューで、既定を500回に上げると決めた。

## What Changes

- `limits.llmCallsPerDay` の既定を、380回から500回に上げる。
- `config.yaml` に値を書いている環境は変わらない。
- README、docs/providers.md、設定の例の記述を合わせる。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `llm-tasks`: 1日あたりの呼び出し回数の上限の既定を500回にする。

## Impact

- `packages/core/src/config.ts` の既定の値と、そのテスト
- 文書: `README.md`、`README.ja.md`、`docs/providers.md`、`examples/config.example.yaml`
- 上限を書いていない環境では、1日に呼べる回数が120回増える。費用のかかるプロバイダーでは、月の予算が引き続き上限になる。
