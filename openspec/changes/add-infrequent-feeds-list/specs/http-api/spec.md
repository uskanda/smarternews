# Spec Delta: http-api

## ADDED Requirements

### Requirement: 更新の少ない購読フィードの記事の絞り込み

記事の一覧のAPIは、`infrequent=true` を受けたとき、更新の少ない購読フィードの配信記事だけを返さなければならない（MUST）。
更新の少ない購読フィードは、直近30日に保存した配信記事が5件以下の購読フィードとする。数え方は、購読フィードの `recentArticleCount` と同じでなければならない（MUST）。
決めるのに使うのは件数だけで、LLMを呼んではならない（MUST）。
`infrequent` は、`unread` などほかの絞り込みと組み合わせられなければならない（MUST）。`recentlyRead=true` との組み合わせは拒まなければならない（MUST）。

#### Scenario: 少ないフィードの記事だけが返る

- **WHEN** 直近30日に6件を保存した購読フィードと、5件を保存した購読フィードがあり、`infrequent=true` で一覧を読む
- **THEN** 5件のフィードの記事だけが返る

#### Scenario: 更新が止まったフィードが入る

- **WHEN** 6件を保存した購読フィードが、その後31日のあいだ何も保存していない
- **THEN** `infrequent=true` の一覧に、そのフィードの残っている記事が入る

#### Scenario: 最近読んだ記事とは組み合わせない

- **WHEN** `recentlyRead=true` と `infrequent=true` をともに渡す
- **THEN** 400が返る

### Requirement: 更新の少ない購読フィードの記事のまとめて既読と件数

まとめて既読のAPIは、`infrequent` が `true` のとき、更新の少ない購読フィードの配信記事だけを既読にしなければならない（MUST）。
件数のAPIは、その一覧の未読の数を `infrequentUnread` として返さなければならない（MUST）。隠した重複は数えてはならない（MUST）。

#### Scenario: その一覧の記事だけが既読になる

- **WHEN** `infrequent` を `true` にして、まとめて既読を呼ぶ
- **THEN** 更新の少ない購読フィードの未読の記事だけが既読になり、ほかの購読フィードの記事とAIが書いた記事は未読のまま残る

#### Scenario: 未読の数が返る

- **WHEN** 更新の少ない購読フィードに未読の記事が5件あり、1件を既読にする
- **THEN** `infrequentUnread` は5から4になる
