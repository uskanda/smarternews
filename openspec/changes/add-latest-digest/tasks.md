# Tasks

## 1. サーバー

- [x] 1.1 パスに `digestTokenFile` を足し、起動のときにトークンを作る。`paths.test.ts` と `runtime.test.ts` で確かめる
- [x] 1.2 `GET /digests/latest.json` を足す。`latest-digest.test.ts` で、応答の形、リストのダイジェスト、404、開封の記録、トークンの範囲を確かめる
- [x] 1.3 `token` コマンドに `digest` を足す。`cli.test.ts` で確かめる

## 2. 文書

- [x] 2.1 `docs/api.md`、`README.md`、`README.ja.md` に、経路とトークンを書く

## 3. 仕上げ

- [x] 3.1 `make verify` を通し、`openspec validate add-latest-digest --strict` を通す
