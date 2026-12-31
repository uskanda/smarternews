# Tasks

## 1. 断られた呼び出しの記録

- [x] 1.1 アダプターに、400番台のHTTPステータスで断られたことを表すエラーを足し、`anthropic` と `openai-compatible` のアダプターから投げる。それぞれのテストで確かめる
- [x] 1.2 移行で、呼び出しの記録に断られたことの列を足し、`TaskRunner` が記録する

## 2. 上限の数え方

- [x] 2.1 `digestsToday` から断られた呼び出しを除く。仕様 `llm-tasks` の「ダイジェストの1日の上限」の各場面を `runner.test.ts` で確かめる
- [x] 2.2 `README.md`、`README.ja.md`、`docs/providers.md`、`docs/api.md` を合わせる

## 3. 全体の確認

- [x] 3.1 `openspec validate skip-refused-digest-calls --strict` と、core とサーバーのテストが通ることを確かめる
