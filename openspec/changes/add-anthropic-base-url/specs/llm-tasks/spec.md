# Spec Delta

## ADDED Requirements

### Requirement: APIのアダプターの宛先

`anthropic` のプロバイダーに宛先（`baseUrl`）が設定されているとき、アダプターはそのプロバイダーへの呼び出しを、設定した宛先に `/v1/messages` を続けたURLへ送らなければならない（MUST）。
宛先が設定されていないとき、アダプターはAnthropicのMessages APIの宛先へ送る。
宛先を設定しても、要求の本文と、`apiKeyEnv` の環境変数の値をキーとして送ることは変わらない。
宛先は `http` か `https` のURLとし、それ以外のとき、サーバーは起動を中止する。

#### Scenario: ゲートウェイを経由する

- **WHEN** `smart` に `baseUrl: http://127.0.0.1:8080/anthropic` を設定し、本文の生成のタスクを `smart` で実行する
- **THEN** 要求は `http://127.0.0.1:8080/anthropic/v1/messages` へ、宛先を設定しないときと同じ本文とキーで送られる

#### Scenario: 宛先を書かない

- **WHEN** `smart` に `baseUrl` を設定せずに、本文の生成のタスクを実行する
- **THEN** 要求はAnthropicのMessages APIの宛先へ送られる

#### Scenario: 使えない宛先を書く

- **WHEN** `smart` に `baseUrl: ftp://127.0.0.1/` を設定してサーバーを起動する
- **THEN** サーバーは起動せず、`providers.smart.baseUrl` が誤りであることを表示する
