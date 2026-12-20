# Proposal

## Why

`anthropic` のアダプターは、AnthropicのMessages APIの決まった宛先だけを呼ぶ。
APIキーをサーバーの環境変数に置かず、LLMのゲートウェイにまとめて持たせたいときに、ゲートウェイを経由させる手段がない。
ゲートウェイはMessages APIと同じ形で応答し、その先でAnthropicのAPIを呼ぶので、宛先さえ変えられれば今のアダプターのまま使える。

## What Changes

- `anthropic` のプロバイダーに、省略できる項目 `baseUrl` を足す。値は `http` か `https` のURLとする。
- `baseUrl` を書いたとき、アダプターはそのURLに `/v1/messages` を続けた宛先へ要求を送る。書かないときは、今までどおりAnthropicの宛先へ送る。
- 送る要求の中身（モデル、構造化出力、思考の量、検索のタスクの道具）と、`apiKeyEnv` の値をキーとして送ることは変えない。キーの値は、ゲートウェイが求めるキーになる。
- 料金の計算と月の予算は、ゲートウェイを経由しても、応答のトークン数から今までどおり求める。
- 特定のゲートウェイの製品には依存しない。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `llm-tasks`：`anthropic` のアダプターの宛先の要件を足す。

## Impact

- `packages/core/src/config.ts`：`anthropic` のプロバイダーの `baseUrl`
- `packages/core/src/llm/anthropic.ts`：SDKに宛先を渡す
- `packages/core/src/llm/providers.ts`：設定の宛先をアダプターに渡す
- `docs/providers.md`、`examples/config.example.yaml`：ゲートウェイを経由する設定
- APIと画面：変えない
