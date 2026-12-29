# Spec Delta

## ADDED Requirements

### Requirement: 本文のリンクの追跡用のパラメーターの除去

配信記事の内容、全文、訳を応答に含めるとき、APIは、その中の `http:` と `https:` のリンクのURLから、追跡用のパラメーターを取り除かなければならない（MUST）。
追跡用のパラメーターは、候補のURLの正規化で取り除くものと同じである。
APIは、ほかのパラメーターと断片を、書かれたとおりに残す。追跡用のパラメーターを持たないリンクは変えない。
保存した内容は、配信されたままにする。
画像のURLと、生成記事の本文は、この要件の対象ではない。

#### Scenario: 追跡用のパラメーターのあるリンク

- **WHEN** 内容に `https://example.org/report?utm_source=feed&id=7#summary` へのリンクを含む配信記事の詳細を要求する
- **THEN** 応答の内容のリンクは `https://example.org/report?id=7#summary` になり、保存した内容のリンクは変わらない

#### Scenario: 追跡用のパラメーターのないリンク

- **WHEN** 内容に `https://example.org/a?q=a%20b` へのリンクを含む配信記事の詳細を要求する
- **THEN** 応答の内容のリンクは、書かれたとおりの `https://example.org/a?q=a%20b` である

#### Scenario: 全文のリンク

- **WHEN** 全文に `fbclid` の付いたリンクを含む配信記事の詳細を要求する
- **THEN** 応答の全文の本文のリンクに `fbclid` は現れない
