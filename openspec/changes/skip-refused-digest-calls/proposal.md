# Proposal

## Why

ダイジェストの1日の上限（既定4回）は、失敗した呼び出しも数える。
プロバイダーが受け付けないキーを設定していた日は、モデルが一度も動かないまま上限に達した。キーを直しても、その日はダイジェストを作れなかった。
上限は利用枠と費用を守るためのもので、何も使っていない呼び出しで減らす理由がない。

## What Changes

- プロバイダーが400番台のHTTPステータスで断った呼び出しを、ダイジェストの1日の上限に数えない。
- ほかの失敗（500番台、時間切れ、接続の失敗、使えない応答）は、これまでどおり数える。
- 呼び出しの記録に、断られた呼び出しであることを残す。
- README、docs/providers.md、docs/api.md の記述を合わせる。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `llm-tasks`: ダイジェストの1日の上限の数え方から、プロバイダーが断った呼び出しを除く。

## Impact

- `packages/core/src/llm`: アダプターの失敗の種類、呼び出しの記録、ダイジェストの数え方
- 移行: 呼び出しの記録に列を1つ足す。これまでの行は、断られていない呼び出しとして扱う
- `GET /api/v1/providers` の `digestsToday` は、断られた呼び出しを含まない数になる
- 文書: `README.md`、`README.ja.md`、`docs/providers.md`、`docs/api.md`
