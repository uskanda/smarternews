# Tasks

## 1. MCPサーバー

- [x] 1.1 `packages/mcp/src/server.test.ts` に、初期化、通知、ping、道具の一覧、各道具、読み取りの要求だけを送ること、書く道具の開け閉め、失敗の伝え方、設定の読み込みのテストを先に書く
- [x] 1.2 `protocol.ts`、`tools.ts`、`config.ts`、`index.ts`、`main.ts` を作り、1.1のテストが通ることを確かめる
- [x] 1.3 標準入出力で、初期化、道具の一覧、道具の呼び出しに答えることを手元で確かめる
- [x] 1.4 `README.md` と `AGENTS.md` に書く

## 2. 全体の確認

- [ ] 2.1 `make verify` と `openspec validate add-mcp-server --strict` が通ることを確かめる
