# Proposal

## Why

利用者は、ダッシュボードのような別のプログラムに、最新のダイジェストを出したい。
ダイジェストを読めるのはAPIだけで、APIのトークンは設定の変更、購読の削除、ダイジェストの作成までできる。表示するだけのプログラムに渡すには、権限が広すぎる。

## What Changes

- 最新のダイジェストの読み出しを足す。`GET /digests/latest.json` が、期間のダイジェストの最新の1件を返す。
- ダイジェスト用のトークンを足す。設定ディレクトリの `digest-token` に置き、初回の起動で作る。このトークンは、最新のダイジェストの読み出しだけを開く。
- `token` コマンドが、`digest` を受け付ける。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `http-api`: 最新のダイジェストの読み出しと、ダイジェスト用のトークンを足す

## Impact

- `packages/core`: パスに `digestTokenFile` を足す。応答のスキーマ `latestDigestSchema` を足す。
- `apps/server`: 経路とトークンの読み込みを足す。`token` コマンドに `digest` を足す。
- `docs/api.md`、`README.md`、`README.ja.md`: 経路とトークンを書く。
- データベースの変更はない。LLMの呼び出しは増えない。
- 更新のあとの最初の起動で、`digest-token` のファイルが1つ増える。すでにあるトークンは変わらない。
