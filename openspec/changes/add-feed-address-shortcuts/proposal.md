# Proposal

## Why

フィードを探すときは、ページを取得して、ページが案内するフィードを読む。
YouTube、GitHub、Reddit、Blueskyのページは、スクリプトで描かれたり、確認の画面をはさんだりして、案内が読めないことがある。GitHubのリポジトリのページは、リリースのフィードを案内しない。
これらのサイトのフィードのURLは、ページのURLから規則で決まる。MinifluxやNewsBlurは、この規則でフィードを見つける。

## What Changes

- フィードを探す要求で、対象のサイトのページのURLを受けたとき、ページを読む前に、URLから導いたフィードを試す。
- 導いたフィードがフィードとして読めたら、それを返す。読めなければ、これまでどおりページを読む。
- GitHubのリポジトリのURLでは、リリース、コミット、タグのフィードを候補として返す。
- ページがフィードを案内せず、正規のURLを名乗るときは、そのURLから導いたフィードを試す。YouTubeの `@` で始まるURLがこれに当たる。
- 規則だけで導き、LLMは呼ばない。画面とAPIの形は変えない。

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `feed-subscriptions`：URLから導くフィードの要件を足す。

## Impact

- `packages/core/src/feeds/shortcuts.ts`（新規）：サイトごとの規則
- `packages/core/src/feeds/discover.ts`：導いたフィードを先に試す処理と、正規のURLからの導き
