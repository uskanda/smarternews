# Tasks

どの作業も、失敗するテストを先に書いてから実装する。テストは実際のAPIを呼ばない。

## 1. 設定

- [x] 1.1 `config.test.ts` に、`anthropic` のプロバイダーが `baseUrl` を受け取り、`http` と `https` 以外のURLを拒否するテストを書く
- [x] 1.2 `packages/core/src/config.ts` の `anthropic` のプロバイダーに `baseUrl` を足し、1.1のテストが通ることを確かめる

## 2. アダプター

- [x] 2.1 `anthropic.test.ts` に、`baseUrl` を渡したとき、要求がその宛先の `/v1/messages` へ、同じキーと同じ本文で送られるテストを書く
- [x] 2.2 `providers.test.ts` に、設定の `baseUrl` がプロバイダーの呼び出しの宛先になるテストを書く
- [x] 2.3 `anthropic.ts` と `providers.ts` で宛先を渡し、2.1と2.2のテストが通ることを確かめる。`baseUrl` のない既存のテストが、Anthropicの宛先のまま通ることも確かめる

## 3. 文書と確かめ

- [x] 3.1 `docs/providers.md` と `examples/config.example.yaml` に、ゲートウェイを経由する設定を書く
- [x] 3.2 `make verify` が通ることを確かめる
- [x] 3.3 `openspec validate add-anthropic-base-url --strict` が通ることを確かめる
