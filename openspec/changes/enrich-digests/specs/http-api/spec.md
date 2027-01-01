# Spec Delta

## ADDED Requirements

### Requirement: ダイジェストの応答の言及の位置

1件のダイジェストの応答は、エグゼクティブサマリーの言及の位置を `executiveLinks` に、各行の言及の位置を行の `links` に持たなければならない（MUST）。
言及の位置は、`start`、`end`、`articleId` からなる。`start` と `end` は、UTF-16の符号単位で数えた文章の中の位置で、`end` はその位置を含まない。
`executiveSummary` と行の `text` は、印を含まない文章とする。
`articles` は、行の根拠の記事に加えて、エグゼクティブサマリーが言及している記事のうち、まだ保存されているものを持つ。

#### Scenario: 言及のあるダイジェスト

- **WHEN** エグゼクティブサマリーが記事10に言及しているダイジェストを読み出す
- **THEN** 応答の `executiveLinks` に記事10の位置があり、`articles` に記事10がある

#### Scenario: 削除された記事への言及

- **WHEN** エグゼクティブサマリーが言及している記事10が削除されたあとで、ダイジェストを読み出す
- **THEN** 応答の `executiveLinks` に記事10の位置は残り、`articles` に記事10はない
