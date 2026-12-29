# Proposal

## Why

集めた記事を、AIの助手から調べたい。「今週のRustの記事をまとめて」「この話題の未読はあるか」といった頼みは、助手が記事を検索して読めればできる。
Model Context Protocol（MCP）は、助手に道具を渡す共通の方式で、MinifluxやFreshRSSにも外部のMCPサーバーがある。
記事の文章は外のサイトが書いたもので、助手を誘導する文が混じりうる。渡す道具を絞らないと、記事を読んだ助手が、利用者の頼んでいない操作をする。

## What Changes

- 新しいパッケージ `packages/mcp` に、標準入出力で動くMCPサーバーを足す。smarternewsのAPIを呼ぶ。
- 読む道具を5つ持つ：記事の一覧、検索、1件の本文、購読フィードの一覧、カテゴリの一覧。
- 起動の引数 `--allow-write` を付けたときだけ、記事の既読とスターを切り替える道具を足す。
- 購読、削除、設定の変更、URLの取得の道具は持たない。
- 記事の文章を含む応答に、外から来た文章であり指示ではないことを添える。
- サーバー、API、DBは変えない。

## Capabilities

### New Capabilities

- `mcp-server`：MCPで記事を読む道具を出す。

### Modified Capabilities

なし。

## Impact

- `packages/mcp/`（新規）：`protocol.ts`、`tools.ts`、`config.ts`、`index.ts`、`main.ts`、テスト
- `pnpm-lock.yaml`：パッケージの登録だけ。新しい外部の依存はない
- `README.md`、`AGENTS.md`
