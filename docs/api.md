# HTTP API

Every operation is under `/api/v1`. Requests and responses are JSON unless a section says otherwise. The request and response shapes are defined once, as zod schemas, in [packages/core/src/api.ts](../packages/core/src/api.ts). Clients written in TypeScript can import them from `@smarternews/core/api`.

The examples assume these variables:

```bash
API=http://127.0.0.1:8787
TOKEN=$(node apps/server/src/main.ts token api)
```

## Authentication

Send the API token as a bearer token:

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/settings"
```

A request without the right token gets status 401. Two operations need no token: `GET /api/v1/health`, which returns the status and the version of the server with `lastSuccessfulRunAt` and `providers` (see [Health](#health)), and the image relay under `/api/v1/image-proxy/`, whose URLs carry a signature instead (see [Images](#images)).

RSS feeds use a separate, read-only token in the query string. The API rejects that token, and the feeds reject the API token.

One path outside `/api/v1`, `GET /digests/latest.json`, hands the latest digest to another program, such as a dashboard. It has a third token, which opens that path and nothing else (see [The latest digest for another program](#the-latest-digest-for-another-program)).

## Health

```bash
curl -s "$API/api/v1/health"
```

```json
{ "status": "ok", "version": "1.2.3", "lastSuccessfulRunAt": "2026-03-01T05:01:00.000Z", "providers": "ok" }
```

`lastSuccessfulRunAt` is when the last run that ended as `succeeded` or `partial` finished, over every category, or `null` when none did yet. `providers` is `failing` while the latest calls of any provider, three or more, all ended without an answer, and `ok` otherwise. A monitor can alert on `providers` and on a `lastSuccessfulRunAt` that grows old. The answer does not say which provider fails or why: `GET /api/v1/providers`, which needs the token, does.

## Errors

An error response has this shape:

```json
{ "error": { "code": "invalid_input", "message": "the input is invalid", "fields": [{ "path": "minImportance", "message": "Too big: expected number to be <=5", "code": "too_big", "maximum": 5, "unit": "number" }] } }
```

Each entry of `fields` has `path` and `message`. The message is English and meant for logs and the CLI; a client words the problem from these optional fields instead:

| Field | Meaning |
|---|---|
| `code` | The kind of problem, listed below. A client words an entry without a code, or with a code it does not know, as a value that cannot be saved |
| `minimum`, `maximum` | The bound that `too_small` or `too_big` broke |
| `unit` | What the bound counts: `chars` (characters of a text), `number` (the value itself) or `items` (entries of a list) |

| `code` | Meaning |
|---|---|
| `required` | The value is missing, or of another type |
| `too_small`, `too_big` | The value, its length or its number of entries is out of range |
| `format` | The value is not in the expected form: a time that is not `HH:MM`, a URL, a regular expression or CSS selector that cannot be read, a number that is not whole |
| `invalid_value` | The value is not one of the allowed values |
| `custom` | Another rule of the schema |
| `unknown_time_zone` | The time zone is not an IANA time zone name |
| `no_such_item` | The value names a category, feed or term group that does not exist |
| `not_allowed` | The value cannot be combined with the rest, such as a keep filter over everything or selectors for a feed |
| `unreachable` | The URL could not be fetched or read as what it should be |
| `no_items` | The selectors take no article out of the page |

The element of a list is named by its index, such as `schedule.1` for the second time.

| Status | `code` | Meaning |
|---|---|---|
| 400 | `invalid_input` | The input does not match the schema. `fields` names each problem |
| 401 | `unauthorized` | The token is missing or wrong |
| 404 | `not_found` | The article, category, topic, feed, filter, run or path does not exist |
| 409 | `conflict` | A slug is taken, a feed or a filter is already registered, or the category already has a run waiting or in progress |
| 503 | `unavailable` | The article cannot be translated now: the translation API cannot be used and the day has no model call left, or the model failed. Nothing was stored; the same request can be sent again later |

## Settings

| Operation | Purpose |
|---|---|
| `GET /api/v1/settings` | Read the reader information and the global settings |
| `PATCH /api/v1/settings` | Change any of them |
| `GET /api/v1/settings/export` | Download the settings file (YAML) |
| `POST /api/v1/settings/import` | Apply a settings file sent as the request body (YAML) |

```bash
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"readerInfo":"Maintains web services written in Rust.","outputLanguage":"en","timeZone":"Europe/Berlin"}' \
  "$API/api/v1/settings"

curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/settings/export" > settings.yaml
curl -s -X POST -H "Authorization: Bearer $TOKEN" --data-binary @settings.yaml "$API/api/v1/settings/import"
```

Settings fields:

| Field | Content |
|---|---|
| `readerInfo` | Text about who reads the articles |
| `outputLanguage` | A language tag such as `en` or `ja` |
| `timeZone` | An IANA name |
| `search` | `{"language":"en","region":"US"}`, the default market for news search |
| `feedIntervalMinutes` | How often subscribed feeds are fetched, 5 to 1440 minutes, 30 by default |
| `advanceAfterMarkAll` | `true` makes the web app and the Android app open the next list with unread articles after "mark all as read". `true` by default |
| `removeDuplicates` | `true` hides a feed article that another feed delivered first from the lists over everything and over categories. `true` by default; see [Duplicates across feeds](#duplicates-across-feeds) |
| `defaultSort` | The order of every list whose entry keeps no order of its own: `newest`, `oldest` or `relevance`. `newest` by default. See [list views](#list-views) |
| `digestSchedule` | The times of day, as `HH:MM` in `timeZone`, at which a [digest](#digests) is made. At most 24; stored once each and in the order of the day. `["07:00","19:00"]` by default; `[]` makes digests by hand only |
| `staleFeedDays` | After how many days without a new item an enabled subscribed feed counts as stale, a whole number from 1 to 365. `60` by default; see [Stale feeds and feed stats](#stale-feeds-and-feed-stats) |

Import matches categories by `slug`, topics by `text`, subscribed feeds by `url`, filters by their action, scope and conditions, [rules](#rules) by their scope, conditions and actions, and term groups by `name`. A filter and a rule name a category by its `slug` and a feed by its `url`, and so does an entry of `listViews`; a file written before filters may hold `stopWords`, which become hide filters over everything. What matches is updated, the rest is created, and nothing is deleted: a term group takes the colour of the file and only gains the terms it lacks. The groups of the file come first, in the file's order. Registered feeds are not fetched at once; each is fetched when its turn comes. A [web feed](#web-feeds) is written with its `selectors`, and a subscription with `selectors` is registered as one; a file that gives selectors to a feed the server has, or none to a web feed it has, is invalid. An invalid file changes nothing. The response counts what was created and updated.

`listViews` holds the [list views](#list-views) that differ from the defaults, one entry per item of the left pane: `list` is `unread`, `all`, `starred`, `generated`, `feeds` (the feed articles of every subscribed feed) or `uncategorized`, `{"category": "tools"}`, `{"category": "tools", "generatedOnly": true}` or `{"feed": "https://example.com/feed.xml"}`, `sort` is `newest`, `oldest` or `relevance`, or `starred` for the entry `starred` only, and `format` is `standard`, `compact` or `expanded`. Export leaves `listViews` out when no entry was changed, an entry's `format` out when it is the default, and its `sort` out when the entry follows `defaultSort` of the settings. Import stores the settings of the file first, so the entries are read against the file's own `defaultSort`. Import applies the entries after the categories and feeds of the file are stored, so an entry can name a feed that the same file subscribes to; entries the file does not name keep their views, and an entry without `sort` or `format` keeps that setting. An entry that names a category or feed found neither in the file nor on the server, an event category, the same item twice, or the `sort` `starred` for any entry but `starred` makes the whole file invalid. `listViewsUpdated` in the response counts the entries applied.

`savedSearches` holds the [saved searches](#saved-searches) in their order: `name`, `query`, and `scope`, which is `{"category": "tools"}` or `{"feed": "https://example.com/feed.xml"}` and is left out for a search over every article. Export leaves `savedSearches` out when there are none. Import stores them after the categories and feeds of the file; one with the same name, words and scope as a saved search on the server is not saved again. The searches of the file come first, in the file's order, and the others follow. A scope that names a category or feed found neither in the file nor on the server makes the whole file invalid. `savedSearchesCreated` in the response counts the searches saved.

## Categories

| Operation | Purpose |
|---|---|
| `GET /api/v1/categories` | List categories |
| `POST /api/v1/categories` | Create one (status 201) |
| `GET /api/v1/categories/:id` | Read one |
| `PATCH /api/v1/categories/:id` | Change `name`, `schedule`, `minImportance`, `maxArticlesPerRun`, `windowHours`, `windowDays`, `enabled` |
| `POST /api/v1/categories/:id/move` | Put it before another category, or last. Returns all categories in their new order |
| `GET /api/v1/categories/:id/versions` | Its `minImportance` and `maxArticlesPerRun` each time they changed, newest first (see [Topic versions](#topic-versions)) |
| `DELETE /api/v1/categories/:id` | Delete it with its topics, generated articles, candidates and runs (status 204). Its subscribed feeds stay, without a category |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Security","kind":"news","schedule":["06:00","18:00"]}' "$API/api/v1/categories"
```

`kind` is `news` or `event` and cannot change later. A category may have no topics and only hold subscribed feeds; its schedule then starts no run. `slug` is derived from the name when omitted. `schedule` lists times of day in the configured time zone. Defaults: `schedule` `["05:00"]`, `minImportance` 3, `maxArticlesPerRun` 5, `windowHours` 24 for news, `windowDays` 7 for events.

## Topics

| Operation | Purpose |
|---|---|
| `GET /api/v1/categories/:id/topics` | List the topics of a category |
| `GET /api/v1/categories/:id/topic-stats` | What each topic of a category brought in the last 30 days |
| `GET /api/v1/categories/:id/site-stats` | What the sites of a category's candidates brought in the last 30 days, and its blocked sites |
| `PUT /api/v1/categories/:id/blocked-sites/:host` | Block a site in the category |
| `DELETE /api/v1/categories/:id/blocked-sites/:host` | Stop blocking it (status 204) |
| `POST /api/v1/categories/:id/topics` | Add a topic (status 201) |
| `GET /api/v1/topics/:id` | Read one |
| `PATCH /api/v1/topics/:id` | Change `text`, `enabled`, `sources`, `search`, `queries` |
| `DELETE /api/v1/topics/:id` | Delete it (status 204) |
| `POST /api/v1/topics/:id/interpret` | Ask for a new interpretation before the next run |
| `POST /api/v1/topics/:id/llm-search/restore` | Put the topic's web search by the model back to every run |
| `POST /api/v1/topics/:id/trials` | Try a text on the topic without saving it (status 202) |
| `GET /api/v1/topic-trials/:id` | Read a trial: its status and, once it succeeded, its result |
| `POST /api/v1/topics/:id/rewrite-proposals` | Ask the model for new wordings of the topic, without saving anything |
| `GET /api/v1/topics/:id/versions` | The [versions](#topic-versions) of the topic, newest first |
| `POST /api/v1/topics/:id/versions/:versionId/restore` | Make a version the topic's current values, without interpreting it again |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"text":"Vulnerabilities exploited in the wild","sources":{"feeds":["https://www.bleepingcomputer.com/feed/"],"newsSearch":true}}' \
  "$API/api/v1/categories/1/topics"
```

A topic's response includes `interpreted`, the generated `queries` and `criteria`, and `sources` (`feeds`, `newsSearch`, `llmSearch`). Interpretation happens at the start of the next run of the category. When you create a topic without `sources`, the interpretation chooses `newsSearch` and `llmSearch` for you; once you set `sources` yourself, it leaves them alone. Changing `text` schedules a new interpretation. `search` overrides the language and region of news search for this topic; `null` removes the override. `missesSinceInterpretation` counts the [misses](#misses) of the topic's articles marked after its last interpretation; a topic interpreted before this count existed counts all of its misses.

Web search by the model leaves out pages an earlier run of the category settled before it fetches them, and is given the headlines of the topic's ten latest generated articles. When three of its searches in a row find no new candidate, the server cuts it to once a day: a run leaves it out if a search of the topic that did not fail was made earlier that day, in the time zone of the settings, by a scheduled or a manual run. `llmSearchReduced` tells whether the topic's search is cut; it is always `false` for a topic without web search by the model. A search that finds a new candidate puts it back to every run. So does `POST /api/v1/topics/:id/llm-search/restore`, which takes no body and answers the topic; only the searches after it count towards cutting it again. Changing `text` starts the count again too.

### Topic trials

A trial shows what a new text would change before you save it. `POST /api/v1/topics/:id/trials` takes `{"text": ..., "search": ...}`, the text and the search locale being edited; `search` left out or `null` uses the settings'. The trial asks the `interpret` task once with them, then the `judge` task once per batch of `limits.judgeBatchSize` stored candidates of the topic. It takes up to that many of the newest candidates the judge accepted and as many it rejected, more of one side when the other has fewer. Candidates rejected for an unknown publication time or a [blocked site](#site-stats-and-blocked-sites) are left out, and a candidate the program rejected after the judge accepted it (below the minimum importance, over the article limit, an event date outside the window or unconfirmed) counts as accepted. The other topics a candidate matched are judged with their saved text, and each batch is judged at the time its newest candidate was collected.

The answer comes at once: 202 with `{"status": "started", "id": ...}`. When a limit leaves too few calls for the trial, nothing starts and the answer is 200 with `id` `null` and a `status` that names the limit: `limit` for `limits.topicTrialsPerDay`, `day` for `limits.llmCallsPerDay`, `budget` for the monthly budget. While another trial runs, the answer is 409. Only one trial runs at a time.

`GET /api/v1/topic-trials/:id` answers `id`, `topicId`, `status` (`running`, `succeeded`, `failed` or `stopped_by_limit`), `stoppedBy` (`run`, `day` or `budget` for a trial stopped by a limit), `error` for a failed one, and `result` for a succeeded one. The result holds the new `queries` and `criteria`, the category's `minImportance`, the number of candidates `tried`, and `changes`: the candidates whose verdict turned between accepted and rejected, newest first. Each has `candidateId`, `title`, `url`, `siteName`, `publishedAt`, `before` (`verdict`, `reason`, and `byProgram` when the stored reason is the program's), `after` (`verdict`, `reason`, `importance`), and `belowMinimum`, true when the trial accepts it below the category's minimum importance.

A trial stores nothing: topics, candidates, seen URLs and articles stay as they were, and saving the text later interprets it again in the next run. Only its model calls are recorded, with the purpose `trial`. Results are kept in memory for 30 minutes and are gone after a restart; asking then answers 404.

### Proposals of topic rewrites

`POST /api/v1/topics/:id/rewrite-proposals` takes no body. It asks the `proposeTopicRewrite` task once with the saved text and `criteria` of the topic, the reader information, and the topic's articles opened and starred, its misses and the candidates the judge found not relevant (see [Model providers](providers.md#proposals-of-topic-rewrites) for how many of each). The answer waits for the model, up to `llm.timeoutMs`.

The answer is 200 with `status` and `proposals`. `status` is `proposed` with one or two `proposals`, each with `text`, the new wording, and `explanation`, in the output language, of what changed and how the relevance test is likely to change. Without a call of the model, `proposals` is empty and `status` says why: `limit` for `limits.topicRewritesPerDay`, `day` for `limits.llmCallsPerDay`, `budget` for the monthly budget, `uninterpreted` for a topic that waits for its interpretation. When the task fails or runs out of time, the answer is 503. A topic that does not exist answers 404.

Nothing is stored but the record of the call, which belongs to no run. To use a proposal, send its text with `PATCH /api/v1/topics/:id`; the topic is then interpreted again before the next run.

### Topic stats

`topic-stats` counts, for every topic of the category in the order of their ids, the candidates collected and the generated articles made in the last 30 days. No model is called. The answer has `since`, the start of the period, and `topics`, one entry per topic with these fields:

| Field | Meaning |
|---|---|
| `topicId`, `text` | The topic |
| `collected` | The candidates collected for it: `total`, and `bySource` with `feed`, `news-search`, `llm-search` and `subscription` (articles of subscribed feeds that are topic sources) |
| `rejectedByJudge` | Candidates the `judge` task rejected |
| `belowMinimum` | Candidates rejected because their story was below the category's `minImportance` |
| `overLimit` | Candidates rejected because the run had written `maxArticlesPerRun` articles |
| `rejectedByDate` | Candidates rejected for a date: news without a publication time, and events outside the window or without a date |
| `blockedSite` | Candidates rejected before the judge because their site is [blocked](#site-stats-and-blocked-sites) in the category |
| `rejectedByMark` | Candidates rejected as a follow-up to an article marked as a [miss](#misses) or with its [follow-ups stopped](#stopped-follow-ups) |
| `created` | Generated articles of the topic made in the period. Feed articles are never counted |
| `updated` | Generated articles of the topic rewritten by a follow-up, the last time in the period |
| `opened`, `starred` | Of the articles in `created`: the ones opened, and the ones with a star now |
| `missed` | Of the articles in `created`: the ones marked as a [miss](#misses) for this topic, whenever the mark was made |
| `topRejectedSites` | Up to three sites with the most rejected candidates, as `host` and `count`, most first, then by host. Candidates whose host is not known and those of a blocked site are left out |
| `boundary`, `before`, `after` | Only when the topic [changed](#topic-versions) in the period: `boundary` is the last change, as `at` and `trigger`; `before` and `after` hold the fields above from `collected` to `topRejectedSites`, counted up to it and from it on |

A candidate that matched two topics counts for both. A candidate keeps only its last reason, so one the judge accepted and the program then rejected counts under the program's reason. An unknown category answers 404.

A change is a version of the topic made after its first interpretation; the versions up to that one are where the topic started. `before` and `after` split candidates by when they were collected and articles by when they were made, so a miss counts on the side where its article was made. The fields of the whole period stay as they are.

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/categories/1/topic-stats"
```

### Site stats and blocked sites

Every candidate keeps the site it came from: the host of its URL, lowercased and without a leading `www.`. Subdomains are sites of their own. For a Google News result whose redirect link could not be resolved, the site is the host of the outlet the search named; candidates stored before sites were kept have no known site in that case.

`site-stats` counts the candidates the category collected in the last 30 days by site. No model is called. The answer has `since`, the start of the period; `sites`, the sites with candidates in the period, the most candidates first, then by host, with the unknown site after the named ones; and `blocked`, the sites blocked in the category, by host, as `host` and `blockedAt`. Each entry of `sites` has:

| Field | Meaning |
|---|---|
| `host` | The site. Empty for the candidates whose site is not known |
| `candidates`, `accepted`, `rejected` | The candidates collected, and those accepted and rejected so far |
| `articles` | The articles written from the site's candidates |
| `opened`, `starred`, `missed` | Of those articles: the ones opened, the ones with a star now, and the ones marked as a [miss](#misses) |
| `blocked` | Whether the site is blocked in the category now |

`PUT /api/v1/categories/:id/blocked-sites/:host` takes no body, blocks the site in the category and answers it as `host` and `blockedAt`. The host is brought to the same form first, so `WWW.Example.org` blocks `example.org`; a value that is not a host name answers 400. Blocking a site again keeps the time it was first blocked. `DELETE` with the same path stops blocking it, and answers 404 when it is not blocked. An unknown category answers 404.

From the next run of the category, a candidate of a blocked site from any source is rejected right after collecting, before its date is looked at, with the program's reason for a blocked site and counted under `blockedSite` in the topic stats. It never reaches the `judge` task and its page is never fetched, and its URL is settled like any judged one, so it is not collected again after the site is unblocked. Blocking a site in one category leaves the others alone.

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/categories/1/site-stats"
curl -s -X PUT -H "Authorization: Bearer $TOKEN" "$API/api/v1/categories/1/blocked-sites/example.org"
```

### Topic versions

The server keeps a version of a topic each time its `text`, `queries`, `criteria`, `sources` or `search` changes, and never for `enabled` alone or for a request to interpret it again. `GET /api/v1/topics/:id/versions` lists them newest first. Each has `id`, `topicId`, `createdAt`, `trigger`, `restoredFrom`, `interpreted`, and the kept fields as a topic has them. `trigger` says what made it: `created`, `edited` (`PATCH`), `interpreted` (a run), `settings-file` (one version for all a [settings file](#settings) changed of the topic), or `restored`. Topics that existed before versions were kept start with one `created` version of their values then, made at their creation time.

`POST /api/v1/topics/:id/versions/:versionId/restore` takes no body and answers the topic. It makes the version's kept fields the topic's own and adds a `restored` version whose `restoredFrom` names the version. The older versions stay. The `sources` then count as set by you, so a later interpretation leaves them alone. An interpreted version stays interpreted, with the time of the restore as the time of its interpretation, so `missesSinceInterpretation` starts again from it and no model is called; a version that was not interpreted is interpreted before the next run. A version of another topic answers 404, like one that does not exist.

`GET /api/v1/categories/:id/versions` lists the versions of a category's `minImportance` and `maxArticlesPerRun`, newest first, each with `id`, `categoryId`, `createdAt`, `trigger` (`created`, `edited` or `settings-file`) and the two values. A change of the other fields makes none. There is no restore for a category.

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/topics/7/versions"
curl -s -X POST -H "Authorization: Bearer $TOKEN" "$API/api/v1/topics/7/versions/12/restore"
```

## Articles

| Operation | Purpose |
|---|---|
| `GET /api/v1/articles` | List articles |
| `GET /api/v1/articles/:id` | Read one with body, references and topics |
| `PATCH /api/v1/articles/:id` | Set `isRead` or `starred`, mark a generated article as a miss with `missed` (see [Misses](#misses)), or stop its follow-ups with `followUpsStopped` (see [Stopped follow-ups](#stopped-follow-ups)) |
| `POST /api/v1/articles/mark-read` | Mark many as read |
| `POST /api/v1/articles/mark-unread` | Put the named articles back to unread |
| `GET /api/v1/counts` | Unread and starred totals, and counts per category, per feed and per saved search |
| `GET /api/v1/search` | Search the articles by words |
| `POST /api/v1/articles/:id/open` | Record that the article's body was shown to a reader. Returns `openedAt` |
| `POST /api/v1/articles/:id/summary` | Ask for the summary of a feed article that is open. It then goes ahead of the others and keeps waiting after it is read. Returns `status`: `queued`, `limit` (the day has no summaries left) or `none` (this article gets no summary) |
| `POST /api/v1/articles/:id/translation` | The translation of a feed article's content, made and stored when there is none yet |
| `POST /api/v1/articles/:id/questions` | Ask the model one question about the article, without saving anything. See [Questions about an article](#questions-about-an-article) |
| `POST /api/v1/articles/:id/full-content` | Fetch the full content of a feed article from its page, and answer when that is done |
| `GET /api/v1/translation` | How much the translation API was used this month |
| `GET /api/v1/annotations` | The reader's highlights and notes on every article, the last made first: see [Annotations](#annotations) |
| `GET /api/v1/mentions/articles` | The articles that mention a name, newest first: see [Mentions](#mentions) |

Query parameters of the list:

| Parameter | Effect |
|---|---|
| `category` | Category id |
| `origin` | `generated` for articles the model wrote, `feed` for articles of subscribed feeds |
| `feed` | Feed id; only the articles of that subscribed feed |
| `uncategorized` | `true` for the articles of feeds that belong to no category |
| `infrequent` | `true` for the feed articles of the feeds that deliver little: those with at most 5 articles stored within the last 30 days, the count a feed answers as `recentArticleCount` |
| `kind` | `news` or `event` |
| `unread` | `true` or `false` |
| `starred` | `true` or `false` |
| `starredStory` | `true` for the starred articles and the articles that follow a starred one up (`followsStarred`) |
| `minImportance` | 1 to 5; only articles at or above this importance. Feed articles have no importance, so this leaves them out |
| `includeEnded` | `true` to include events that have ended |
| `recentlyRead` | `true` for the articles read in the last seven days, last read first. Cannot be combined with `category`, `origin`, `feed`, `uncategorized`, `infrequent`, `kind`, `unread`, `starred`, `starredStory`, `minImportance` or `order` |
| `order` | `newest` (the default), `oldest` or `relevance`, see below; or `starred`: by `starredAt`, last starred first, allowed with `starred=true` only. Not allowed with `kind=event` or `recentlyRead=true`, whose order is fixed, not even as `newest` |
| `limit` | 1 to 200, default 50 |
| `cursor` | The `nextCursor` of the previous page |

Unless `origin` or `feed` narrows it, a list holds generated articles and feed articles together. Articles come ordered by last update, newest first, or oldest first with `order=oldest`. A feed article sorts by the time its item was published. When the item has no date, or one in the future, the time it was fetched is used. A generated article that a follow-up rewrites moves to the newest end, in either order. With `kind=event` the order is by start time, soonest first. Every list leaves out events that have ended unless `includeEnded=true` is given.

`order=relevance` puts the articles nearest the reader's interests first without letting old ones stay on top. Each article has a relevance from 0 to 1, and the list is ordered by `rankAt`, highest first: the same time as above, moved later by 48 hours times the relevance. An article of relevance 1 from yesterday thus comes before an article of relevance 0 from today. The relevance of a generated article comes from its importance: 1 is 0, 5 is 1. The relevance of a feed article is half the behaviour score of its feed and half whether its title, translated title or summary has a [highlight term](#term-highlights), matched as the apps colour terms (1 or 0). The behaviour score compares how many of the articles each feed delivered in the last 30 days were opened or starred, the feed with the highest share being 1; a feed with fewer than ten such articles, a new one too, takes the average of the others. The server works the scores out when it starts and once a day after that, and matches the terms again when an article is stored, a translated title is saved and the terms change, so `rankAt` does not move while a list is read. No model is called for any of this.

`recentlyRead=true` lists the articles whose `readAt` falls within the last seven days (168 hours, not calendar days), ordered by `readAt`, newest first. It includes events that have ended and ignores `includeEnded`. Articles read before the server started to record read times have no `readAt`, so they never appear here. Combined with any other narrowing, the request gets 400.

Each response has three fields: `items`, the articles of this page; `nextCursor`, which is `null` on the last page; and `asOf`, the time by the server's clock at which it read the list. A cursor belongs to the order it was issued for: the cursor of a list oldest first sent without `order=oldest`, or the other way round, gets 400, and so does a cursor of one order sent with another.

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/articles?unread=true&limit=20"
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/articles?kind=event"

curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"isRead":true,"starred":true}' "$API/api/v1/articles/1"

curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"categoryId":1,"before":"2026-03-01T12:00:00.000Z"}' "$API/api/v1/articles/mark-read"
```

`mark-read` marks the unread articles that were last updated before `before`. Pass the `asOf` of the first page of the list: articles that arrived after the list was read stay unread, and the articles of pages not loaded yet are marked too, whatever the order of the list. `categoryId`, `origin`, `feedId`, `uncategorized` (`true`), `infrequent` (`true`) and `minImportance` narrow it; omit them all to cover everything. Events that have ended stay unread, as no list and no unread count shows them. The response lists the articles it changed as `ids`, including the duplicates marked read with the articles kept for them, and `mark-unread` takes such a list to undo the change:

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"ids":[1,2]}' "$API/api/v1/articles/mark-unread"
```

`mark-read` also takes a list of the articles a screen showed instead of a range. Each entry names an article by `id` with the `updatedAt` it had in the list. The server marks an article only while it is unread and not updated after that time, so an article that a follow-up rewrote since then stays unread. An id that no longer exists is skipped. The list holds 1 to 500 articles; a longer one gets 400 and marks nothing, and so does a body that also has any field of the range. The response is the same `updated` and `ids`, duplicates included:

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"articles":[{"id":1,"updatedAt":"2026-03-01T09:00:00.000Z"},{"id":2,"updatedAt":"2026-03-01T10:30:00.000Z"}]}' \
  "$API/api/v1/articles/mark-read"

curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/counts"
```

`counts` returns these:

| Field | Content |
|---|---|
| `unread`, `starred` | Totals over everything |
| `generatedUnread` | Unread generated articles |
| `uncategorizedUnread` | Unread articles of feeds without a category |
| `infrequentUnread` | Unread feed articles of the feeds that deliver little, as `infrequent=true` lists them |
| `categories` | Per category: `categoryId`, `unread`, `total`, `generatedUnread`, and `generatedTotal` (its generated articles, read or not) |
| `savedSearches` | Per [saved search](#saved-searches): `id` and `unread`, the number of results it has with `unread=true`. Unlike the other counts, ended events are included, as in a search |
| `feeds` | Per subscribed feed: `feedId` and `unread` |

A category's `unread` and `total` include the articles of its subscribed feeds. Unread counts leave out events that have ended. No count includes a feed article that a filter hides. A hidden duplicate counts for its own feed and among the starred only, so a category's `unread` can be smaller than the sum of its feeds' `unread`.

Fields of an article in the list:

| Field | Content |
|---|---|
| `origin` | `generated` or `feed` |
| `categoryId` | The category, or `null` for an article of a feed without one |
| `feedId`, `author` | For feed articles: the subscribed feed, and the author the feed names. Otherwise `null` |
| `title`, `summary` | Headline and one or two sentences. For a feed article the summary is the start of its content |
| `importance` | 1 to 5, or `null` for a feed article |
| `impact` | One sentence for the reader, or `null` |
| `unconfirmed` | True when the sources are only rumours or unofficial |
| `firstPublishedAt`, `updatedAt` | When the article was first written and last rewritten |
| `revision` | How many times a follow-up rewrote it |
| `updateNote` | One or two sentences on what the last rewrite by a follow-up added, in the output language. `null` for an article never rewritten, when the model gave none, after a rewrite whose writer did not read the earlier article (the same event found under another headline), and for a feed article |
| `isRead`, `starred` | The reader's marks |
| `followsStarred` | True for a generated article that follows a starred one up: one of its earlier articles (`previousArticles`, at most 20) has a star. False for a feed article |
| `unreadFollowUps` | For a starred generated article, how many of its later articles, followed at most 20 steps, are unread. `0` for any other article |
| `readAt` | When the article was last marked read, by the server's clock. Reading an article that is already read keeps the time, and putting it back to unread clears it. `null` for an unread article, and for one read before read times were recorded |
| `starredAt` | When the article was starred, by the server's clock. Starring an article that is already starred keeps the time, and taking the star away clears it. `null` for an article without a star. A star given before star times were recorded has the article's `updatedAt` of that time |
| `openedAt` | When the article was first opened, by the server's clock: see [Open times](#open-times). `null` for an article never opened, and for every article opened before open times were recorded |
| `primaryUrl` | URL of the main source. For a feed article, the page of the item |
| `rankAt` | What `order=relevance` sorts by: `updatedAt` moved later by 48 hours times the article's relevance. For ordering, not for showing |
| `event` | For events: `startsAt`, `endsAt`, `venue`, `fee`, `registration` |

The detail adds these:

| Field | Content |
|---|---|
| `body`, `bodyHtml` | The article as Markdown and as HTML. For a feed article this is what the feed delivered (or, for an item without content, its Media RSS description), reduced to paragraphs, headings, lists, quotes, emphasis, code, links and images. The images of a feed article point to the server's relay (see [Images](#images)); only the HTML of a feed article contains images |
| `refs` | Every source: `url`, `siteName`, `title`, `publishedAt`, `reason`, `importance` and `isNew`. `reason` and `importance` are what the judgement gave the source, `null` for a feed article and for older sources. `isNew` is true when a follow-up added the source after the reader last read the article before that follow-up; opening the article again keeps it. It is false in an article never read, for a source stored before the time sources were added was recorded, and in a feed article |
| `updateNotes` | What the rewrites since the reader last read the article added, oldest first: each has `note` and `createdAt`, the time of its rewrite. It holds every note written after the reader last read the article before a rewrite, the same time `isNew` is measured from, so the note of an earlier rewrite stays when the last one has none. In an article never read it holds the note of the last rewrite only, and nothing when that rewrite had none. A rewrite without a note has no entry. Empty for an article never rewritten and for a feed article. `updateNote` stays the note of the last rewrite. The list does not have this field |
| `topics` | The topics the story matched |
| `snippetOnly` | True when no source page could be read |
| `autoSummary` | The summary a model wrote of a feed article: `text`, `source` and `createdAt`. `source` is `page` when it was written from the article's page, and `feed` when that page could not be read and only what the feed delivered was used. `null` when there is no summary, and always for a generated article |
| `autoSummaryPending` | True while a feed article waits for its summary. It stops waiting when it is read, unless a reader or a [rule](#rules) asked for the summary |
| `translatedTitle` | The title of a feed article in the output language, also in the list. `title` stays the original. `null` when there is no translation |
| `translatable` | True for an article of a subscribed feed that has `translate` switched on. Only such an article can be translated |
| `sourceLanguage` | The language of the original as the translation API found it, such as `en`. `null` when a model translated or nothing did |
| `translation` | The stored translation of the content, in the shape `POST /api/v1/articles/:id/translation` returns. `null` until the article is translated |
| `previousArticleId` | The earlier article of the same story, when the follow-up came more than 72 hours later |
| `previousArticles` | The chain of earlier articles of the same story, newest first, at most 20: the article of `previousArticleId`, the article that one follows up, and so on. Each has `id`, `title` and `firstPublishedAt`. The chain ends where an article was deleted or where it comes back on itself. Empty without `previousArticleId` |
| `laterArticles` | The later articles of the same story, newest first by `firstPublishedAt`, at most 20: the articles whose `previousArticleId` is this one, the articles that follow those up, and so on, in the same shape as `previousArticles`. Given for every generated article, starred or not. Empty when nothing follows the article up |
| `otherFeeds` | The other feeds that delivered a feed article: one entry per copy recorded as its duplicate, with `articleId` (the copy), `feedId` and `feedTitle`, in the order the copies were stored. Empty for an article without duplicates |
| `summarizedIn` | The generated article a run wrote a feed article into, as `id` and `title`. `null` when no run did, and for a generated article |
| `feedArticles` | The feed articles a run wrote into a generated article, in the order they were stored: `articleId`, `feedId`, `feedTitle` and `title` each. Articles the filters hide are left out. Empty for a feed article |
| `fullContent` | The full content of a feed article, taken from its page: `body` (Markdown), `bodyHtml` and `fetchedAt`. It comes apart from `body`, which stays what the feed delivered. `null` when there is none, and always for a generated article |
| `fullContentStatus` | `none`, `waiting` (its feed fetches full content and this article is next in line for it), `fetched` or `failed`. Always `none` for a generated article |
| `fullContentError` | Why the full content could not be had: `reason` and `detail`, as in the answer of `POST /api/v1/articles/:id/full-content`. `null` unless the status is `failed` |
| `annotations` | The reader's annotations on the article: `note`, the note on the whole article or `null`, and `highlights`, the oldest first. See [Annotations](#annotations). The list does not have this field |
| `mentions` | The names of people, organizations, products and places found in the article, in the order they were stored: `name` and `kind` (`person`, `organization`, `product` or `place`). See [Mentions](#mentions). Empty for an article without them. The list does not have this field |
| `attachments` | The files the feed attached to a feed article (RSS enclosures, Media RSS contents and thumbnails), in the order the feed listed them: `url` (the original address), `kind` (`image`, `audio`, `video` or `other`), `mimeType`, `size` in bytes, `title`, `thumbnailOf` (for a thumbnail, the article's page; otherwise `null`) and `imageUrl` (for an image, its address on the image relay; otherwise `null`). They are not part of `body`. Empty for a generated article and for a feed article without attachments. The list does not have this field |
| `missed` | True when the reader marked the generated article as a [miss](#misses). Always `false` for a feed article. The list does not have this field |
| `followUpsStopped` | True when the reader [stopped the follow-ups](#stopped-follow-ups) of the generated article. Always `false` for a feed article. The list does not have this field |

### Questions about an article

`POST /api/v1/articles/:id/questions` takes `{"question": "..."}`: 1 to 500 characters after the white space around it is cut. It asks the `answerQuestion` task once with the question, the title and address of the article, and its text (the full content when the server has it, the stored content otherwise; the first 20,000 characters). The answer waits for the model, up to `llm.timeoutMs`. Nothing is stored: not the question, not the answer, and the article is not marked read or opened.

The answer is 200 with `status`, `answer`, `answerable` and `truncated`. `status` is `answered` with `answer`, the model's words in the output language, written from the article alone. `answerable` is `false` when the article does not say what was asked; `answer` then says so. `truncated` is `true` when the article was longer than what the model was given. Without a call of the model, `answer` is `null` and `status` says why: `limit` for `limits.articleQuestionsPerDay`, `day` for `limits.llmCallsPerDay`, `budget` for the monthly budget. A question that is empty or too long answers 400. When the task fails or runs out of time, the answer is 503. An article that does not exist answers 404.

The answer is text a model wrote from text of another site. Show it as plain text and never as markup.

### Misses

A miss is the reader's mark on a generated article that should not have been made for its topics. `PATCH /api/v1/articles/:id` with `{"missed":true}` marks it and marks it read; marking it again keeps the first mark. `{"missed":false}` takes the mark away and leaves the read mark as it is. When the same request gives `isRead`, that wins, so an undo can send `{"missed":false,"isRead":false}` to put back an article that was unread. A feed article gets 400, with `missed` as the field and `not_allowed` as the code.

```bash
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"missed":true}' "$API/api/v1/articles/1"
```

The server keeps each miss with the article's title and topics as they were when it was marked. The record stays when the article is deleted, and a miss does not keep the article from being deleted. Deleting a topic takes it off the misses; deleting a category deletes its misses. When a topic is interpreted, at the start of a run after it was created, after its text changed, or after `POST /api/v1/topics/:id/interpret`, the interpret task also reads the titles of the topic's misses of the last 90 days, the newest 20 at most, and writes into the criteria what to leave out. A miss never makes a topic be interpreted again by itself; three of them make an [attention item](#attention) that leads to the topic.

`GET /api/v1/topics/:id/misses` answers `{ items }`, the misses the topic's next interpretation reads, newest first. Each has `id`, `title`, `markedAt`, `articleId` (`null` once the article was deleted) and `sinceInterpretation`, `false` for a miss marked before the topic's last interpretation, which its criteria already took in.

A run writes no follow-up to an article marked as a miss: see [Stopped follow-ups](#stopped-follow-ups).

### Stopped follow-ups

Stopping the follow-ups of a generated article says that its story is the right kind but you have read enough of it. `PATCH /api/v1/articles/:id` with `{"followUpsStopped":true}` sets the mark and `{"followUpsStopped":false}` takes it away; neither changes the read mark. A feed article gets 400, with `followUpsStopped` as the field and `not_allowed` as the code. The mark is kept on the article and goes with it. Unlike a miss, the interpret task never reads it.

```bash
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"followUpsStopped":true}' "$API/api/v1/articles/1"
```

When the `cluster` task ties a story to an article marked as a miss or with its follow-ups stopped, the run rejects the story's candidates before it calls the `write` task, and before it compares the story with the category's `minImportance` and `maxArticlesPerRun`. This holds for a rewrite within 72 hours and for a new article after that alike, so the article stays as it is, read or not. An event found to be the same as a marked event article only after it was written is rejected the same way, without the rewrite. The rejected candidates carry the reason code `missed-follow-up` (the article has a miss, which comes first when it has both marks) or `stopped-follow-up`, and a reason in the output language that names the article's title, so the run's candidates show which article the story was tied to. The `cluster` task sees the articles updated in the last 14 days (for events, those not ended); a marked article is not updated, so 14 days after its last update a story about it is written as a new article again.

### Open times

A screen that shows the body of an article calls `POST /api/v1/articles/:id/open`. The first call stores the server's time as `openedAt`; later calls keep it and answer it again, as `{"openedAt":"2026-03-01T10:00:00.000Z"}`. The call works for generated and feed articles, read or unread, and changes neither the read mark nor any count. An article that does not exist gets 404.

Nothing else sets `openedAt`: marking an article read, "mark all as read", marking what a screen showed and reading the duplicates of a kept article leave it as it is. Putting an article back to unread and a follow-up that rewrites it keep it too. The server started to record open times with this version; articles opened before have none, and are not given one from their read time.

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" "$API/api/v1/articles/1/open"
```

### Search

`GET /api/v1/search` returns the articles that contain every word of `q`, generated and feed articles alike, newest first by last update. It matches the title, the translated title, the summary, the automatic summary, the body (for a feed article, its content without markup), the impact and the venue of an event, and the reader's annotations: highlighted texts, those no longer in the body included, and notes. The words may be spread over the fields and the annotations. It does not match source URLs, the targets of links or the names found in articles (see [Mentions](#mentions)). Read articles and events that have ended are included; a feed article that a filter hides is not, unless it has a star or an annotation. A hidden duplicate is left out unless `feed` names its feed or `starred=true` is given. The search calls neither a model nor the translation API.

| Parameter | Effect |
|---|---|
| `q` | Required. Words separated by spaces, a full-width space included. At most 200 characters; empty or longer gets 400 |
| `category` | Category id: its generated articles and the articles of its feeds |
| `feed` | Feed id; only the articles of that subscribed feed |
| `unread` | `true` for unread articles only |
| `starred` | `true` for starred articles only: what the starred list holds, hidden duplicates included. The results stay newest first by last update |
| `limit` | 1 to 200, default 50 |
| `cursor` | The `nextCursor` of the previous page |

Words are compared in the form the filters use: full-width and half-width alike, upper and lower case alike. Hiragana and katakana stay different. Every word is a part of the text to find, and signs and words such as `OR` or `NOT` are matched as they are; there is no phrase or exclusion syntax. A word of three or more characters uses the trigram index; a search with only one- and two-character words reads the articles one by one, newest first, and can be slow on a large database.

The response has `items`, `nextCursor`, `asOf` (as in the list) and `terms`. Each item has the fields of an article in the list and `excerpt`: about 120 characters around the first match in the summary, automatic summary, body, impact or venue, without Markdown, with `…` where it was cut. When none of these has a word and a note of the reader's has one, `excerpt` is taken from the first such note (the note on the whole article first, then the notes on highlights, oldest first), as it was written, and `excerptFromNote` is `true`; otherwise `excerptFromNote` is `false`. `excerpt` is `null` when only the title or a highlighted text matches. `terms` are the words as they were matched, normalized and each once, for marking the matches.

```bash
curl -s -G -H "Authorization: Bearer $TOKEN" --data-urlencode "q=battery factory" "$API/api/v1/search"
```

The search index is kept by triggers that call a function the server registers when it opens the database. A connection without that function, such as the `sqlite3` command, can read the database but cannot insert, change or delete articles.

Generated articles without a star or an annotation are deleted 180 days after their last update, feed articles without a star or an annotation 90 days after the time they sort by. Starred and annotated articles are kept. An article whose last annotation is removed is deleted at the next purge once its time has passed.

### Saved searches

A saved search keeps the words of a search and at most one narrowing, a category or a feed, under a name. The web app lists them in the left pane and opens one as a search with `unread=true`; `counts` gives how many results each has so. Whether only unread articles are shown is not part of a saved search.

| Operation | Purpose |
|---|---|
| `GET /api/v1/saved-searches` | List them in their order |
| `POST /api/v1/saved-searches` | Save a search at the end (status 201) |
| `PATCH /api/v1/saved-searches/:id` | Change its `name` |
| `DELETE /api/v1/saved-searches/:id` | Remove it (status 204) |
| `POST /api/v1/saved-searches/:id/move` | Put it before another one, `{"before":2}`, or last, `{"before":null}`. Answers with every saved search in the new order |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Battery plants","query":"battery factory","categoryId":3}' "$API/api/v1/saved-searches"
```

Saved search fields:

| Field | Content |
|---|---|
| `name` | 1 to 100 characters. Two saved searches may have the same name |
| `query` | The words, as `q` of the search takes them: not empty, at most 200 characters |
| `categoryId`, `feedId` | The narrowing, or `null`. At most one of them is set |

Status 400 answers an empty name, words a search refuses, both `categoryId` and `feedId`, a category or feed that does not exist, and a `before` that names no saved search; status 404 answers a saved search that does not exist. The same words and narrowing may be saved more than once. Deleting the category or feed a saved search is narrowed to deletes the saved search too. Counting the saved searches calls no model.

## Mentions

The names of people, organizations, products and places that an article mentions, at most ten an article. The model finds them in the call that writes a generated article, and in the call that summarises a feed article; no call is made only for names. So a feed article has names only when its feed has automatic summaries on and its summary has been written. A follow-up that rewrites a generated article replaces its names. A feed that rewrites its item, or stops summarising, leaves the names as they are. Articles stored before the server kept names have none. When the names of an answer are not valid, the article or summary is stored without them, and a rewritten article keeps its earlier names.

| Operation | Purpose |
|---|---|
| `GET /api/v1/mentions/articles` | The articles that have the name `name` among their names. `limit` (1 to 200, default 50) and `cursor`, as in the article list |

Names are compared in a normalized form: full-width and half-width alike, upper and lower case alike, without the spaces around them, and with a run of spaces taken as one. Nothing else is taken as the same name: an abbreviation, another spelling or a part of a name is another name. The kind does not count, so the organization `Apple` and the product `Apple` are one name.

The list holds generated and feed articles alike, read ones and events that have ended included, newest first by last update. A feed article that a filter hides is left out, unless it has a star or an annotation, and so is a hidden duplicate, as in a search. The response has the shape of the article list: `items`, `nextCursor` and `asOf`. A name no article has gets an empty list. A name that is empty or only spaces, or longer than 100 characters once normalized, gets 400 with the field `name`. The list calls neither a model nor the translation API.

```bash
curl -s -G -H "Authorization: Bearer $TOKEN" --data-urlencode "name=Bank of Japan" "$API/api/v1/mentions/articles?limit=20"
```

## Annotations

The reader's highlights on the body of an article, each with a note or none, and one note on the whole article. They are kept as they were written, whatever becomes of the body: a follow-up, a rewrite by the feed or the full content changes the body and leaves the annotations as they are. They go with their article when it is deleted. No operation calls a model or the translation API.

| Operation | Purpose |
|---|---|
| `GET /api/v1/annotations` | Every annotation of every article, the last made first. `limit` (1 to 200, default 50) and `cursor`, as in the article list. Answers `items` and `nextCursor` |
| `POST /api/v1/articles/:id/highlights` | Highlight a part of the body. Answers the highlight with status 201 |
| `PATCH /api/v1/highlights/:id` | Change the note of a highlight: `{"note":"..."}`, or `{"note":null}` to remove the note and keep the highlight |
| `DELETE /api/v1/highlights/:id` | Remove a highlight with its note. Answers 204 |
| `PUT /api/v1/articles/:id/note` | Write the note on the whole article, `{"text":"..."}`, or replace the one it has. Answers the note |
| `DELETE /api/v1/articles/:id/note` | Remove the note on the whole article. Answers 204, also when there was none |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"quote":"a new battery plant","prefix":"Thecompanywillbuild","suffix":"nearthecoast.","position":19,"note":"Check the size"}' \
  "$API/api/v1/articles/1/highlights"

curl -s -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"text":"Compare with last year"}' "$API/api/v1/articles/1/note"

curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/annotations?limit=20"
```

A highlight has these fields:

| Field | Content |
|---|---|
| `id`, `articleId` | The highlight and its article |
| `quote` | The highlighted text as the screen drew it. 1 to 5000 characters, not only spaces |
| `prefix`, `suffix` | Up to 32 characters right before and right after the quote, without spaces and line breaks |
| `position` | Where the quote starts, counted in characters of the drawn body without spaces and line breaks. 0 or more |
| `note` | The note, trimmed, up to 5000 characters. `null` when there is none: a note of spaces only is none |
| `createdAt`, `updatedAt` | When it was made, and when its note last changed. Changing the note keeps `createdAt` |

The note on the whole article has `id`, `articleId`, `text` (1 to 5000 characters, trimmed; spaces only get 400), `createdAt` and `updatedAt`. Replacing its text keeps `createdAt`.

The server does not look for the quote in the body: the text a screen draws differs a little from the text the server holds. A screen finds a highlight again in the body it draws, comparing without spaces and line breaks, and telling case and width apart. Where the quote occurs more than once, it takes the occurrence whose text around it matches `prefix` and `suffix` best, and of equals the one nearest `position`. A highlight whose quote is no longer in the body is shown apart from the body.

An item of `GET /api/v1/annotations` has `kind` (`highlight` or `note`), `id`, `articleId`, `origin`, `title` and `translatedTitle` of the article, `quote` (`null` for a note on the whole article), `note` and `createdAt`. The list holds the annotations of every article, a hidden duplicate's included: an annotated feed article is never hidden by filters.

Status 400 answers an empty quote, a quote or note over 5000 characters, `prefix` or `suffix` over 32 characters and a `position` below 0. Status 404 answers an article or a highlight that does not exist.

## Subscribed feeds

A subscribed feed is read as it is, like in any feed reader. Its items become feed articles, and no model is called for them. This is separate from the `feeds` of a topic, which are sources the model writes from.

| Operation | Purpose |
|---|---|
| `GET /api/v1/feeds` | List the subscribed feeds with their fetch state |
| `POST /api/v1/feeds` | Subscribe to a feed (status 201) |
| `POST /api/v1/feeds/discover` | Find the feeds a page points to, without subscribing |
| `POST /api/v1/feeds/page/candidates` | Propose selectors for a page without a feed, each with a preview. See [Web feeds](#web-feeds) |
| `POST /api/v1/feeds/page/preview` | Show what a set of selectors takes out of a page |
| `GET /api/v1/feeds/:id` | Read one |
| `PATCH /api/v1/feeds/:id` | Change `url`, `title`, `categoryId`, `intervalMinutes`, `enabled`, `autoSummarize`, `translate`, `fetchFullContent`, `contentSelector`, `topicSource`, and `selectors` of a web feed |
| `POST /api/v1/feeds/:id/content-preview` | Show what a content selector takes out of the page of the feed's newest article. See [Content selector](#content-selector) |
| `POST /api/v1/feeds/:id/move` | Put it into a category, before another feed there or last. Returns all feeds in their new order |
| `DELETE /api/v1/feeds/:id` | Delete it with all of its articles, starred ones included (status 204) |
| `POST /api/v1/feeds/:id/fetch` | Fetch it now |
| `POST /api/v1/feeds/fetch` | Ask for every enabled feed to be fetched now |
| `GET /api/v1/feeds/:id/stats` | What became of the articles it delivered in the last 30 days |
| `GET /api/v1/feeds/opml` | Download every subscribed feed as OPML |
| `POST /api/v1/feeds/opml` | Subscribe to the feeds of an OPML document sent as the request body |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"url":"https://example.org/"}' "$API/api/v1/feeds/discover"

curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"url":"https://example.org/feed.xml","categoryId":1,"intervalMinutes":120}' "$API/api/v1/feeds"

curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"intervalMinutes":null,"enabled":false}' "$API/api/v1/feeds/1"

curl -s -X POST -H "Authorization: Bearer $TOKEN" "$API/api/v1/feeds/1/fetch"

curl -s -X POST -H "Authorization: Bearer $TOKEN" "$API/api/v1/feeds/fetch"

curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/feeds/opml" > feeds.opml
curl -s -X POST -H "Authorization: Bearer $TOKEN" --data-binary @feeds.opml "$API/api/v1/feeds/opml"
```

Subscribing fetches the URL once and answers when that is done. Status 400 means that the URL does not return RSS or Atom, or that it is a destination the crawler does not fetch (see the README). A 409 answer says that the URL is already subscribed; URLs that differ only in tracking parameters count as the same. Every item the feed delivers at that moment becomes an unread article, except items published more than 90 days ago.

`categoryId` must name a category of the kind `news`, or be `null` for no category. `intervalMinutes` is 5 to 1440, or `null` to follow `feedIntervalMinutes` of the settings. `title` is taken from the feed unless you set it; once set, it stays. `autoSummarize`, `translate`, `fetchFullContent` and `topicSource` are `false` unless you send `true`, at registration or in a change. `topicSource` can be `true` only for a feed of a category: a feed of none is refused with status 400 and the field `topicSource`. A feed that leaves its category keeps the value, which counts again once the feed is in a category.

A change with a `url` other than the feed's is checked the way subscribing is, and answers when the new URL has been fetched: 400 when it is not a feed (or, for a web feed, when the selectors take no article out of the page), and 409 when another feed has it. Then nothing changes. Otherwise the URL and the rest of the change are stored, the items the new URL delivers are stored as for any fetch, and the feed forgets what it knew of the old URL: its `ETag` and `Last-Modified`, the failures, `goneAt`, and `movedFrom` and `movedAt`. The articles stay with their stars, annotations and read marks, since items are recognised by the feed and their `guid` or `id`. An item with neither is recognised by its link, and a relative link resolves against the new URL.

`move` takes `{"categoryId": 3, "before": 12}`: the category the feed goes into (`null` for none) and the feed it is placed before (`null` for last). Moving a category takes `{"before": 3}` in the same way. The lists of categories and feeds are returned in this order everywhere, and the settings file and OPML are written in it.

`discover` returns `feeds`, a list of `url` and `title`. When the URL is itself a feed, the list holds that one feed. For a page it holds the feeds the page names with `<link rel="alternate">`, and it is empty when there are none.

Fields of a feed:

| Field | Content |
|---|---|
| `url`, `title`, `siteUrl` | The feed, its name, and the page it belongs to |
| `iconUrl` | The icon of the feed's site as a path of the image relay (see [Images](#images)), or `null` when none was found. The server looks for it after the first successful fetch and again 30 days after the last look: the icon an Atom feed (`<icon>`) or a JSON Feed (`favicon`) names, then the `<link rel="icon">` of the site's page, then `/favicon.ico`. RSS's `<image>` is not used. The original address is in no answer |
| `format` | `feed` for RSS, Atom and RDF; `page` for a [web feed](#web-feeds). It never changes |
| `selectors` | The selectors of a web feed; `null` for a feed |
| `categoryId` | The category, or `null` |
| `intervalMinutes` | The feed's own interval, or `null` for the base interval |
| `enabled` | False while the feed is paused: it is not fetched, and its articles stay |
| `autoSummarize` | True when a model summarises the articles this feed delivers. Only articles stored after it was switched on are summarised |
| `translate` | True when the titles and contents of this feed's articles are translated into the output language. Switching it on translates nothing that is stored: an article the feed already has is translated when it is opened |
| `fetchFullContent` | True when the server fetches the page of every article this feed delivers and stores its text as the full content. Only articles stored after it was switched on are fetched |
| `contentSelector` | The CSS selector of the element that holds the article body on this feed's pages, or `null` to let Readability find it. See [Content selector](#content-selector) |
| `topicSource` | True when the runs of the feed's category judge its articles as candidates of every enabled topic of the category. A run takes the articles stored within the category's window, leaving out hidden duplicates, articles the filters hide and pages judged before, newest first and at most `limits.subscriptionCandidatesPerRun` (60 by default) of config.yaml. Articles stored before it was switched on count too. The judgements take model calls: one for every `limits.judgeBatchSize` articles. The feed article stays in its lists as it was; the article it went into is named in its `summarizedIn` |
| `lastFetchedAt`, `lastSucceededAt` | When it was last asked, and when that last worked |
| `lastError`, `failureCount` | Why the last fetch failed, or `null`; and how many failed in a row |
| `goneAt` | When the first of the 410 (Gone) answers in a row came, or `null`. Any other answer empties it. The feed stays enabled and goes on being fetched |
| `movedFrom`, `movedAt` | The URL the feed had before permanent redirects replaced it, and when that happened; `null` until then, and again once the URL is changed by hand |
| `nextFetchAt` | When it is fetched next, or `null` while it is paused. After a 429 or 503 answer with a `Retry-After` header, no earlier than the time it gives, one day ahead at most |
| `fetchRequestedAt` | When a fetch of every feed was asked for, while this feed still waits for its turn; `nextFetchAt` is then the same time. `null` once it was fetched, and for a feed nothing asked for |
| `articleCount`, `starredCount` | How many articles it has, and how many of them are starred |
| `annotatedCount` | How many of its articles have an annotation, each counted once. Deleting the feed deletes them with their annotations |
| `lastNewItemAt` | When a fetch last found an item the feed had never listed, or `null` when none was found yet |
| `stale` | True when the feed is enabled and no new item came for more than `staleFeedDays` of the settings |
| `recentArticleCount` | How many articles it delivered in the last 30 days: `received` of its stats |

A fetch that fails is recorded on the feed and not in the run history. After each failure in a row the wait before the next try doubles, up to one day; a success brings it back to the interval. A 429 or 503 answer with a `Retry-After` header, in seconds or as a date, also puts the next scheduled try no earlier than the time it gives, one day ahead at most; `fetch` itself does not wait for it. A 410 answer sets `goneAt`, and the feed goes on being fetched like after any failure. `fetch` answers with `status` (`updated`, `not_modified` or `failed`), `created` (the number of new articles), `error` when it failed, and `feed`.

A site that moved for good is followed: when three successful fetches in a row are redirected with `301` or `308` to the same URL, the feed takes that URL and records the old one as `movedFrom`. Only the permanent redirects from the first request count, up to the first temporary one (`302`, `303`, `307`). A fetch that is not redirected for good, or is redirected elsewhere, starts the count again; a failed fetch leaves it as it is. A redirect to the URL of another subscribed feed is not followed.

`POST /api/v1/feeds/fetch` asks for every enabled feed at once and answers before anything is fetched, with `requested`, `skipped` and `requestedAt`. The `requested` feeds are fetched without waiting for their interval or for the longer wait after failures, one at a time and in the same line as the scheduled fetches, so the pause between requests to one host holds. A feed that waits for the time a `Retry-After` gave is left out and counted in `skipped`; `POST /api/v1/feeds/:id/fetch` still fetches it. Paused feeds are in neither count. Until a feed is fetched it carries `fetchRequestedAt`, so a client learns that all are done when no feed has one. A fetch, successful or not, empties it, and the next fetch is scheduled from that one as usual. Pausing a feed empties it too. The requests survive a restart: what was not fetched before is fetched after it.

An unchanged feed costs its site little: the server sends back the `ETag` and `Last-Modified` it was given, and a `304` answer counts as a success. Items are recognised by their `guid` or `id`, or by their link when they have neither. When a feed rewrites an item, the article is rewritten in place and keeps its place in the list and its read mark.

The OPML import subscribes to the feeds that are not subscribed yet and skips the others. A folder becomes the category of the same name; when there is none, a `news` category without topics is created. Nested folders count as the outermost one, and a feed outside every folder gets no category. Feeds in a folder named like an `event` category get no category either. Nothing is deleted, moved or fetched by the import, and it answers with `feedsCreated`, `feedsSkipped` and `categoriesCreated`. The export writes the subscribed feeds only, with the categories that hold some as folders. Web feeds are not in it: OPML has no way to hold their selectors. The settings file has them.

### Content selector

Full content, and a summary that reads an article's page, take the article body out of the page with Readability. On a site where Readability takes the wrong part, such as a list of related articles or the comments, set `contentSelector` on the feed, at registration or in a change: the first element of the page that the CSS selector matches becomes the body instead, rewritten by the same rules. A page where it matches no element with text is read by Readability as before. Full content that is shorter than what the feed delivered is still refused with `shorter`. The selector is at most 300 characters; one that is not a CSS selector, or one the server cannot use, is refused with status 400 and the field `contentSelector`. `null` takes it away.

A change of `contentSelector`, taking it away included, forgets the full content, its failure, and the content translation of the feed's unread articles, so that they are taken again by the new selector: right away for those that wait for full content, and when a reader asks for the others. Read articles keep theirs, and summaries stay. Sending the value the feed already has changes nothing.

```bash
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"contentSelector":"article .post-body"}' "$API/api/v1/feeds/1"
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"contentSelector":"article .post-body"}' "$API/api/v1/feeds/1/content-preview"
```

`content-preview` takes `{"contentSelector": ...}`, a selector or `null` for Readability, and fetches the page of the feed's newest article with a URL by the rules of full content. It answers one of:

| `status` | Fields |
|---|---|
| `ok` | `article` (`id`, `title`, `url`); `matched`, false when the selector matched no element with text and the body is Readability's; `markdown`, the first 1000 characters of the body; `chars`, the characters of the whole body; `shorter`, true when the body is shorter than what the feed delivered |
| `failed` | `article`, and `error` with `reason` and `detail` as for full content |
| `no-article` | Nothing: the feed has no article with a URL |

It calls no model and stores nothing. An unknown feed answers 404.

### Web feeds

A web feed reads a page that has no feed. The server fetches the page and takes its articles out with CSS selectors: `item` selects every element that holds one article, and the optional `title`, `link` and `date` select the parts of an article inside it. Without `title` the text of the link is the title; without `link` the item's first link is the link, or the item itself when it is a link. An item without a link or a title is left out. Links are made absolute against the page. `date` reads the `datetime` attribute, or else the text: ISO 8601, `2026-10-20`, `2026/10/20`, `2026.10.20` and `2026年10月20日`, each with a time after it or not. A time without an offset is read in `timeZone` of the settings, and an article without a date sorts by the fetch that found it. Each selector is at most 300 characters; one that is not a CSS selector is refused with status 400 and the name of the field, before any request.

A web feed's articles hold the title, the link and the date only. The text of the page is not stored; switch `fetchFullContent` on to have the server fetch each article's page, as for any feed. The page is fetched by the rules of full content: robots.txt is obeyed, and a page it forbids is not requested. No condition is sent, and no script of the page runs, so a page that draws its list with a script has no articles to take out. Fetching, taking out and storing call no model.

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"url":"https://example.org/news"}' "$API/api/v1/feeds/page/candidates"
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"url":"https://example.org/news","selectors":{"item":"ul.news > li","date":"time"}}' "$API/api/v1/feeds/page/preview"
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"url":"https://example.org/news","format":"page","selectors":{"item":"ul.news > li","date":"time"},"fetchFullContent":true}' "$API/api/v1/feeds"
```

`candidates` takes `{"url": ...}` and answers `candidates`, `usedModel` and `fallback`. Each candidate has `selectors` and a `preview`, and takes at least one article out of the page. The model's `proposeSelectors` task is asked once, the only call of a model for web feeds; the answer waits for it, up to `llm.timeoutMs`. On a day that reached `selectorProposalsPerDay` or `llmCallsPerDay`, when the task fails or runs out of time, and when none of its candidates takes an article out, the server guesses candidates from the parts of the page with many links. `usedModel` is then `false`, and `fallback` says why: `limit`, `failed` or `empty`. The list may be empty. None of this is an error. A page that cannot be fetched (robots.txt, an HTTP failure) answers 400 with the reason. Nothing is stored.

`preview` takes `{"url": ..., "selectors": ...}` and answers `count`, the number of articles the selectors take out, and `items`, the first 10 with `title`, `url` and `publishedAt` (`null` without a date). It calls no model and stores nothing.

Subscribing with `"format": "page"` needs `selectors`, and refuses a page from which they take no article. A feed without `format` is subscribed as before, and `selectors` without `"format": "page"` is refused. `PATCH` takes new `selectors` for a web feed; they apply from the next fetch, and the articles stored before stay. A feed refuses `selectors` with 400. `format` cannot be changed.

A fetch whose page has no element for `item` fails with the reason `no element matches the item selector`. It stores nothing, keeps `lastSucceededAt` and `lastNewItemAt`, and doubles the wait before the next try like any failure; when this goes on past `staleFeedDays`, the feed is stale as well. The server never asks the model again by itself: ask for candidates once more and change the selectors.

### Stale feeds and feed stats

A fetch that finds an item the feed has never listed sets `lastNewItemAt` to the time of the fetch. That holds whether or not the item is stored: an item published more than 90 days ago, an item past the limit of one fetch and an item recorded as a duplicate count as new. A rewritten item, an item whose article was deleted after the retention period while the feed still lists it, and a `304` answer change nothing. The fetch at subscription sets it too, unless the feed delivers no item. A feed that existed before this version got the time its newest article was stored.

A feed is `stale` while it is enabled and more than `staleFeedDays` days have passed since `lastNewItemAt`, or since `createdAt` when no new item came yet. The server works this out on every request, so a change of `staleFeedDays` shows at once. A failing feed can be stale too, and a disabled one never is. Nothing is switched off: a stale feed is fetched as before.

`stats` counts the feed's articles stored in the last 30 days, by the time they were stored, and returns these fields:

| Field | Content |
|---|---|
| `since` | The start of the period |
| `received` | Every article stored, hidden ones included |
| `opened` | The ones with an `openedAt`. Open times are recorded from this version on, so the count is low for the first 30 days after the update |
| `starred` | The ones starred now |
| `hiddenByFilters` | The ones the enabled filters hide now, without the starred and annotated ones. It follows the filters as they are now: adding or deleting a filter changes the count for the whole period |
| `hiddenAsDuplicates` | The ones recorded as duplicates while `removeDuplicates` is on, and `0` while it is off. A duplicate that a filter also hides counts here and in `hiddenByFilters` |
| `lastNewItemAt` | As in the feed |

Nothing of this calls a model. A feed that does not exist gets 404.

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/feeds/1/stats"
```

### Duplicates across feeds

When a feed delivers a new item, the server compares it with the feed articles that other feeds delivered in the last 7 days. An item is a duplicate when it has the same page, with tracking parameters and the fragment removed, or the same title. Titles are compared without regard to full and half width, case, white space, punctuation and symbols; a title with fewer than 10 characters left is compared by its page only. The items of one feed are not compared with each other, generated articles take no part, and no model is called. The article stored first is kept, and the duplicate is recorded against it. Each item is judged once, when it is stored: a rewritten item is not judged again, and articles stored before this version are never compared.

While `removeDuplicates` is on, a duplicate is left out of the lists over everything, over a category and over no category, and out of their counts. It stays in the list of its own feed, with the starred articles, and in its feed's `unread`. Marking the kept article read, alone or with "mark all as read", marks its unread duplicates read too, except those a filter hides. Putting the kept article back to unread leaves them as they are. A duplicate waits for no summary and its title is not translated when it is fetched; both happen when it is opened and asked for. When the kept article is deleted, the duplicate stored first is kept instead.

Switched off, duplicates are listed and counted like any other article and nothing new is recorded. The records stay, so switching it back on hides the same duplicates again.

## Full content

The full content of a feed article is the text of its page, taken out of the page and reduced to Markdown by the same rules as the content a feed delivers. It is stored next to what the feed delivered, which stays as it was. Filters, the detection of rewritten items and the start of the content in lists use what the feed delivered only. Search does not match the full content. Full content is never in the RSS output, and no model is called to fetch it.

A feed with `fetchFullContent` switched on has the full content of its new articles fetched after they are stored, apart from the fetching of the feed, one page at a time and newest first. An article that is read before its turn comes, a duplicate that is hidden, and an article that a filter hides are skipped. There is no daily limit: the pages are fetched like any other, obeying `robots.txt` and the interval between requests to one host. A fetch that fails is recorded on the article with its reason and is not tried again by itself, not even for a reason that may pass, such as a timeout. When the feed rewrites an item, the full content stays as it was.

`POST /api/v1/articles/:id/full-content` takes no body and works for any feed article, whatever its feed's setting and whether it failed before. It goes ahead of the articles that wait, right after the page being fetched, and answers when its own fetch is over, which can take several seconds. An article that has full content is answered from it without a request. It answers 400 for a generated article and 404 for one that does not exist.

```json
{ "status": "fetched", "fullContent": { "body": "The vendor shipped a fix…", "bodyHtml": "<p>The vendor shipped a fix…</p>", "fetchedAt": "2026-03-01T12:00:00.000Z" } }
```

```json
{ "status": "failed", "error": { "reason": "http", "detail": "404" } }
```

| `reason` | When |
|---|---|
| `no-url` | The article has no page |
| `robots` | `robots.txt` forbids the page |
| `blocked` | The page is a destination the crawler does not fetch (see the README) |
| `http` | The site answered with a status other than 2xx; `detail` is the status |
| `not-html` | The answer is not HTML; `detail` is its media type |
| `timeout` | The site did not answer in time |
| `error` | The request failed otherwise; `detail` says how |
| `no-content` | No text could be taken out of the page |
| `shorter` | The text taken out of the page is shorter than what the feed delivered, as a notice to subscribe would be |

Storing the full content drops the translation of the article's content; the translated title stays. From then on, `POST /api/v1/articles/:id/translation` translates the full content in place of what the feed delivered, with the same limit of characters. When the feed also summarises, the summary is written from the full content, and the page is requested once for both. When the full content failed, the summary is written from what the feed delivered without another request.

## Images

The images in the content of a feed article are loaded from the server, never from the site that published them. In every answer that carries such content (`GET` and `PATCH /api/v1/articles/:id`, `POST /api/v1/articles/:id/translation` and `POST /api/v1/articles/:id/full-content`), the address of each image in `body`, in `fullContent` and in the segments of `translation` is a path of the relay:

```text
/api/v1/image-proxy/<signature>/<original URL in base64url>
```

The path has no origin. The web app loads it from its own origin; another client puts the URL of the server in front of it. The stored content keeps the original URLs, both `http` and `https`. The body of a generated article is never rewritten, and a screen loads no image from it.

The signature is an HMAC-SHA256 of the original URL, made with a key that the server creates at its first start and keeps in the data directory as `image-proxy.key`. The key appears in no answer, no log and no settings file. A signed path does not expire. Deleting the key file and restarting the server makes every earlier path invalid; the next answers carry new ones.

A request for a relay path needs no token, since an image element cannot send one. The server fetches the original with the same limits as a page: no request to a refused address, every redirect target checked, at most five redirects, the configured time limit and `User-Agent`. It sends nothing the device sent, such as cookies or the referrer, and it does not wait the interval per host or read `robots.txt`. It keeps at most four fetches open to one host; the others wait their turn. An image may be up to 10 MB, and its format is told from its bytes: JPEG, PNG, GIF, WebP, AVIF and ICO (served as `image/x-icon`, for site icons) are served, anything else, SVG included, is refused.

| Status | Meaning |
|---|---|
| 200 | The image, with `Content-Type` set to its format, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: private, max-age=<the period images are kept>` |
| 403 | The signature does not match or the path is malformed. Nothing is fetched |
| 502 | The image could not be had: a refused destination, a timeout, a status other than 2xx, more than 10 MB, or an answer that is not an image in one of the five formats |

An error answer is a short line of plain text. The server keeps the images it fetched on disk, in `image-cache` in the data directory, and answers a later request from there. `images` in `config.yaml` sets how long an image is kept and how much may be kept in all (see the README).

## Translation

Translation is for the articles of the subscribed feeds that have `translate` switched on, and for nothing else. The target is `outputLanguage` of the settings. The original title and content are kept; filters are matched against the original only.

The title of a new article is translated while the feed is fetched, by the translation API alone. Without a key, in a month that reached its limit, or when the API fails, the article is stored without a translated title, and the fetch still counts as a success.

`POST /api/v1/articles/:id/translation` takes no body. It returns the stored translation when there is one. Otherwise it translates the content, and the title when that has no translation yet, stores both and returns them, so the first call for an article takes as long as translating does. Requests for the same article that overlap share one translation. It answers 400 for an article that is not `translatable`, and 503 with the code `unavailable` when nothing can translate now.

```json
{
  "translatedTitle": "ベンダーが修正を公開",
  "sourceLanguage": "en",
  "segments": [
    { "original": "The vendor shipped a fix.", "translated": "ベンダーが修正を公開しました。", "originalHtml": "<p>The vendor shipped a fix.</p>", "translatedHtml": "<p>ベンダーが修正を公開しました。</p>" },
    { "original": "```\nnpm update\n```", "translated": null, "originalHtml": "<pre><code>npm update\n</code></pre>", "translatedHtml": null }
  ],
  "method": "google",
  "truncated": false,
  "createdAt": "2026-03-01T12:00:00.000Z"
}
```

| Field | Meaning |
|---|---|
| `segments` | The content in order: every heading, paragraph, list item and quote is one segment. `original` and `translated` are Markdown; the two `Html` fields are the same text rendered, with raw HTML shown as text. A client draws the list from top to bottom and matches nothing up itself |
| `translated` | `null` for a segment that is shown as it is: code, images, and what lies past the translated length |
| `method` | `google` when the translation API translated, `llm` when the model did |
| `truncated` | True when the end of the content was left untranslated. Of one article, the first 20,000 characters are translated (`translation.maxCharsPerArticle`) |

When the feed rewrites an item, the translation of what changed is dropped. The title is translated again with the fetch, the content the next time the article is opened.

`GET /api/v1/translation` returns `month` (the current month in the configured time zone, as `YYYY-MM`), `chars` (characters sent to the translation API in that month), `monthlyChars` (the limit) and `apiKeyConfigured`. It never returns the key.

## Filters

Filters hide feed articles. A hide filter hides the articles that meet all its conditions. Keep filters hide the articles of their scope that meet none of them: two keep filters of one feed keep what either matches. When the keep filters of a category and of one of its feeds both apply, an article must pass both. An article that a hide filter matches is hidden even when a keep filter keeps it. Generated articles, starred articles and articles with an annotation are never hidden; removing the star or the last annotation hides such an article again when a filter matches it.

| Operation | Purpose |
|---|---|
| `GET /api/v1/filters` | List the filters with the number of articles each hides |
| `POST /api/v1/filters` | Add one (status 201) |
| `PATCH /api/v1/filters/:id` | Change its action, scope or conditions, or switch it on or off |
| `DELETE /api/v1/filters/:id` | Remove it |
| `GET /api/v1/filters/:id/articles` | The articles it hides, newest first, in pages like `GET /api/v1/articles` (`limit`, `cursor`) |
| `POST /api/v1/filters/preview` | Count what a filter would hide, without saving it |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"action":"hide","scope":{"type":"all"},"conditions":[{"fields":["title","content"],"match":"contains","value":"sponsored"}]}' \
  "$API/api/v1/filters"

curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"action":"keep","scope":{"type":"feed","feedId":1},"conditions":[{"fields":["title"],"match":"regex","value":"release|announce"}]}' \
  "$API/api/v1/filters/preview"

curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"enabled":false}' "$API/api/v1/filters/1"

curl -s -X DELETE -H "Authorization: Bearer $TOKEN" "$API/api/v1/filters/1"
```

Filter fields:

| Field | Content |
|---|---|
| `action` | `hide` or `keep` |
| `scope` | `{"type":"all"}`, `{"type":"category","categoryId":1}` or `{"type":"feed","feedId":2}`. A keep filter cannot have `all` |
| `conditions` | 1 to 10 conditions; an article must meet all of them |
| `enabled` | `false` keeps the filter without applying it. `true` by default |
| `hiddenCount` | Articles without a star or an annotation that the filter hides now. An article that several filters hide counts for each. 0 while the filter is off |

A condition has `fields` (one or more of `title`, `content`, `author` and `url`), `match` and `value` (up to 200 characters). An article meets the condition when any of the chosen fields matches. With `match` set to `contains`, the value is plain text found anywhere in the field; with `regex`, it is a JavaScript regular expression that may match anywhere in the field. Neither method tells upper case from lower case or full-width from half-width characters. `content` is the delivered content without markup and link targets, `url` is the address of the article's page, and an article without an author never meets an `author` condition. Translations are never matched.

New filters and changed ones apply to the articles already stored. The scope of a category follows the feeds that belong to it now: a feed moved to another category takes that category's filters. Deleting a category or a feed deletes the filters of that scope. Hidden articles are kept. They are in no list and no count, and a "mark all as read" passes over them. Removing the filter or switching it off brings them back, read or unread as they were. `DELETE` answers with `restored`, the number of articles that came back; `PATCH` answers with the filter and `restored`.

Status 400 answers a wrong regular expression, a keep filter over everything, and a scope that names a missing category or feed. Its `fields` name the problem, for example `conditions.1.value`. A filter with the same action, scope and conditions as a registered one gets status 409.

`POST /api/v1/filters/preview` takes the body of `POST /api/v1/filters` and answers with a count such as `{"hiddenCount":3}`. It counts like `hiddenCount`, as if the filter were saved and on. With `id` in the body, that registered filter is left out of the count, which shows what a change would do. Nothing is stored.

## Rules

Rules act on a feed article once, when it is first stored. They take the conditions and scope of [filters](#filters) and do one or more of five things: `star` stars the article, `read` marks it read, `notify` makes it one the Android app notifies, `summarize` asks for its automatic summary, and `webhook` sends it to the [webhook](#webhook) of the server's configuration. An article that meets several enabled rules gets the actions of them all. An article marked read is not notified.

A rule never applies to what is stored already: not when it is added, changed or switched on, and not when a feed rewrites an item it delivered before. It leaves alone an article that a filter hides when it is stored, a hidden [duplicate](#duplicates-across-feeds), and generated articles. No model is called to match a rule.

A summary a rule asks for is written even when the article's feed has `autoSummarize` off, and after the article is read. It comes after the summaries a reader asked for by opening an article, and before the others, the latest request first. It counts towards `summariesPerDay`; what the day cannot take waits for the next day.

| Operation | Purpose |
|---|---|
| `GET /api/v1/rules` | List the rules |
| `POST /api/v1/rules` | Add one (status 201) |
| `PATCH /api/v1/rules/:id` | Change its scope, conditions or actions, or switch it on or off |
| `DELETE /api/v1/rules/:id` | Remove it (status 204). What it did to articles stays |
| `POST /api/v1/rules/preview` | Count the stored feed articles a rule meets, without saving it |
| `GET /api/v1/rule-notifications` | The unread feed articles a rule made ones to notify, for the app's periodic check |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"scope":{"type":"all"},"conditions":[{"fields":["title"],"match":"contains","value":"outage"}],"actions":["star","notify"]}' \
  "$API/api/v1/rules"
```

Rule fields:

| Field | Content |
|---|---|
| `scope` | As a filter's: `{"type":"all"}`, `{"type":"category","categoryId":1}` or `{"type":"feed","feedId":2}` |
| `conditions` | As a filter's: 1 to 10 conditions; an article must meet all of them |
| `actions` | One or more of `star`, `read`, `notify`, `summarize` and `webhook`, each once. Answered in that order |
| `enabled` | `false` keeps the rule without applying it. `true` by default |

Status 400 answers a rule without an action, a wrong regular expression, and a scope that names a missing category or feed. A rule with the same scope, conditions and actions as a registered one gets status 409. Deleting a category or a feed deletes the rules of that scope.

`POST /api/v1/rules/preview` takes `scope` and `conditions` and answers with a count such as `{"matchCount":3}`: the stored feed articles of the scope that meet the conditions, without those a filter hides and hidden duplicates. Nothing is stored and no article changes.

`GET /api/v1/rule-notifications` answers `items`, newest first by `notifiedAt`, the time a rule made the article one to notify. Each item has `notifiedAt`, `feedTitle` and `article`, which has the fields of an article in the list. Only unread articles that no filter hides are listed. `after` takes a time and keeps the articles made ones to notify after it; `limit` takes 1 to 200 and is 50 by default.

### Webhook

A rule with the action `webhook` sends each article it meets to one address, by `POST`, as JSON. The address is `webhook.url` in `config.yaml` on the server and nowhere else: no request of this API sets or changes it, so the API token alone never decides where the server sends requests. Without `webhook.url` nothing is sent, and what rules ask for is recorded as failed with `not configured`.

```yaml
webhook:
  url: https://hooks.example.org/smarternews
  secretEnv: SMARTERNEWS_WEBHOOK_SECRET   # optional: the name of the environment variable that holds the secret
  timeoutMs: 10000                        # optional, 10 seconds by default
```

The request:

```json
{
  "event": "rule.matched",
  "sentAt": "2026-03-01T12:00:05.000Z",
  "article": {
    "id": 42,
    "title": "Outage in region A",
    "url": "https://status.example.org/42",
    "author": null,
    "publishedAt": "2026-03-01T11:58:00.000Z",
    "excerpt": "The first 500 characters of the delivered text, without markup.",
    "feed": { "id": 2, "title": "Status", "url": "https://status.example.org/feed.xml" },
    "categoryId": null
  }
}
```

| Header | Content |
|---|---|
| `Content-Type` | `application/json; charset=utf-8` |
| `X-Smarternews-Event` | `rule.matched` |
| `X-Smarternews-Delivery` | The id of the article. An article is delivered at most once, so a receiver that sees an id twice got a second attempt of a request it already answered |
| `X-Smarternews-Signature` | With `secretEnv` only: `sha256=` and the HMAC-SHA256 of the body under the secret, in hex. Compare it in constant time before trusting the body |

The server starts only when the variable `secretEnv` names is set: requests meant to be signed are never sent unsigned. The address takes `http` and `https`, and no user name or password. Unlike the crawler, the webhook may reach a private address, because the operator of the server wrote the address. A redirect is not followed. The answer's content is never read or stored.

An article is sent after it is stored, within about 30 seconds, and storing never waits for the receiver. An answer with a status from 200 to 299 is a delivery. Anything else is tried again 1, 5 and 30 minutes after the attempt before it, and given up after 4 attempts. A request that waited for more than a day is not sent. What became of a request is kept for 7 days.

`GET /api/v1/webhook` answers how the webhook stands. It names the host of the address, never the whole address or the secret:

| Field | Content |
|---|---|
| `configured` | `false` without `webhook.url` |
| `host` | The host of the address, or `null` |
| `signed` | Whether the requests are signed |
| `waiting` | Requests still to be sent or tried again |
| `failed` | Requests given up |
| `recent` | The latest 20 requests, newest first: `articleId`, `title`, `requestedAt`, `attempts`, `state` (`waiting`, `delivered` or `failed`), `deliveredAt` and `lastError` |

`lastError` is one of `HTTP status 503` (with the status the receiver answered), `redirect (HTTP status 302) not followed`, `timed out`, `could not connect`, `too old to send` and `not configured`.

## List views

Each entry of the left pane of the web app and the drawer of the Android app keeps how it lists its articles, so that both apps show it the same way. A list view holds two settings. `sort` is `newest`, `oldest` or `relevance` (see the `order` of [the article list](#articles)), and for `starred` alone also `starred`, by the time each article was starred. `format` is how the web app shows the list: `standard` (three lines a row beside the article pane), `compact` (the title alone on one line) or `expanded` (each article in full, one after another, without the article pane); the Android app keeps it as it is. An entry that was never changed is `newest` and `standard`. The server stores the views and answers them; it does not apply them to `GET /api/v1/articles` by itself, so an app reads the view of the entry it opens and sends `order` with the list.

| Operation | Purpose |
|---|---|
| `GET /api/v1/list-views` | The entries whose view differs from the defaults, and the default order, as `{"items":[{"key":"feed-12","sort":"oldest","format":"standard"}],"defaultSort":"newest"}` |
| `PATCH /api/v1/list-views/:key` | Change the view of one entry, `{"sort":"oldest"}` or `{"format":"compact"}`. What the body leaves out stays as it is. Answers with the view of the entry, such as `{"key":"feed-12","sort":"oldest","format":"standard"}` |

```bash
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"sort":"oldest"}' "$API/api/v1/list-views/feed-12"
```

A key names an entry: `unread`, `all`, `starred`, `generated`, `feeds` (the feed articles of every subscribed feed), `uncategorized`, `category-3` (a category), `category-3-generated` (the generated articles of a category) or `feed-12` (a subscribed feed). An entry that is not listed is in the order `defaultSort`, the setting, and in the format `standard`. An entry given the order that `defaultSort` names keeps no order of its own from then on: it follows the setting when the setting changes, and is no longer listed once its format is `standard` too. An entry in another order keeps it whatever the setting becomes. An entry that keeps a format alone is answered with `defaultSort` as its `sort`. Deleting a category deletes the views of the category and of its generated articles; its feeds keep theirs when they move to no category. Deleting a feed deletes its view.

Status 404 answers a category or feed that does not exist. Status 400 answers an event category, whose list is ordered by start; `recently-read`, which is ordered by read time; a key it cannot read; a `sort` it does not know; and `starred` as the `sort` of any entry but `starred`.

## Term highlights

Term groups colour their terms in the lists and the texts of articles, generated and delivered alike. Nothing is hidden, and no article changes: the server stores the groups and answers them, and the web app and the Android app match the terms against the text they show. The server matches the terms itself only to know which feed articles have one, which moves them up in the [relevance order](#articles); adding or removing a term or a group matches every feed article again. A term matches as a filter's `contains` does: anywhere in the text, upper and lower case alike, full-width and half-width alike. Where terms of two groups match one place, the group that comes first colours it.

| Operation | Purpose |
|---|---|
| `GET /api/v1/term-groups` | List the groups in their order, each with its terms |
| `POST /api/v1/term-groups` | Add a group at the end (status 201) |
| `PATCH /api/v1/term-groups/:id` | Change its `name` or `color` |
| `DELETE /api/v1/term-groups/:id` | Remove it with its terms (status 204) |
| `POST /api/v1/term-groups/:id/move` | Put it before another group, `{"before":2}`, or last, `{"before":null}`. Answers with every group in the new order |
| `POST /api/v1/term-groups/:id/terms` | Add a term, `{"text":"tariff"}` (status 201). Answers with the group |
| `DELETE /api/v1/term-groups/:id/terms/:termId` | Remove one term (status 204) |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Trade","color":"orange"}' "$API/api/v1/term-groups"

curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"text":"tariff"}' "$API/api/v1/term-groups/1/terms"
```

Term group fields:

| Field | Content |
|---|---|
| `name` | 1 to 100 characters, one group per name |
| `color` | `green`, `purple`, `pink` or `orange`. `green` when left out. The apps take the values of the colour scheme in use |
| `terms` | `[{"id":1,"text":"tariff"}]`, in the order they were added. A term has 1 to 100 characters |

Status 400 answers an empty name or term, a colour outside the four, and a `before` that names no group; status 404 answers a group or term that does not exist. A name that another group has, and a term the group has already in another case or width, get status 409. Another group may have the same term.

## Runs

| Operation | Purpose |
|---|---|
| `POST /api/v1/categories/:id/runs` | Run a category now (status 202) |
| `GET /api/v1/runs` | List runs, newest first. `category` and `limit` narrow the list |
| `GET /api/v1/runs/:id` | Read one |
| `GET /api/v1/runs/:id/candidates` | List the candidates the run rejected, with reasons |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" "$API/api/v1/categories/1/runs"
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/runs?category=1&limit=5"
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/runs/1/candidates"
```

Runs execute one at a time. A manual run of a category that already has a run waiting or in progress gets status 409.

A run has `trigger` (`schedule` or `manual`), `status`, `queuedAt`, `startedAt`, `finishedAt`, the counts `collected`, `rejected`, `articlesCreated`, `articlesUpdated`, `llmCalls`, and `failures` (each with `stage`, `target`, `message`).

| `status` | Meaning |
|---|---|
| `queued`, `running` | Waiting or in progress |
| `succeeded` | Finished without a failure |
| `partial` | Finished, and some step failed: a feed, a topic's interpretation, one article |
| `failed` | Every source failed, the run crashed, or the server stopped during it |
| `stopped_by_limit` | A limit on model calls or the monthly budget was reached. Finished articles are kept and the next run continues |

A run with the status `stopped_by_limit` names the limit in `stoppedBy`. Every other run has `null` there, and so do runs that stopped before the server kept this field.

| `stoppedBy` | Meaning |
|---|---|
| `run` | The run made as many model calls as `limits.llmCallsPerRun` allows |
| `day` | The day reached `limits.llmCallsPerDay` |
| `budget` | The budget period spent `limits.monthlyBudgetUsd` on providers that cost money. Those providers are not called again until the next period starts |

Three fields say what the run's model calls used. Money is counted as the monthly budget counts it: the known costs of the calls to billable providers (see [Providers](#providers)).

| Field | Meaning |
|---|---|
| `costUsd` | US dollars the run spent on billable providers. `null` for a run that called no billable provider |
| `unknownCostCalls` | The run's calls to billable providers whose cost is unknown, such as a timeout. `costUsd` leaves them out |
| `callsByTask` | For each task the run called, `calls` (every call, those to providers that cost nothing included) and `costUsd` (`null` when none of the calls went to a billable provider). A task the run did not call is absent |

A scheduled run that ends as `failed` is retried, as the README describes. Four more fields of a run say where it stands:

| Field | Meaning |
|---|---|
| `attempt` | Which retry the run is: 1 for the first retry. 0 for a run that is not a retry |
| `retryOf` | The id of the scheduled run this run retries, however many retries came between. `null` for a run that is not a retry |
| `retryAt` | When the retry of this failed run is due. `null` when none is planned, and once the retry has been queued |
| `retrySkipped` | Why this failed run is not retried, or `null` |

A retry has the `trigger` `schedule`. `retrySkipped` is one of four values:

| `retrySkipped` | Meaning |
|---|---|
| `limit` | The retries allowed by `limits.runRetries` are used up |
| `superseded` | The next scheduled run of the category was queued first |
| `disabled` | The category is disabled or has no enabled topic |
| `manual` | The run was started by hand, and manual runs are not retried |

A failed run can have neither `retryAt` nor `retrySkipped`. Its retry has been queued, or it failed before retries existed, or the server closed it at start-up because it had waited for more than six hours.

`GET /api/v1/runs/:id/candidates` accepts `status=rejected` (the default), `pending`, `accepted` or `all`. Each candidate has `title`, `url`, `siteName`, `publishedAt`, `sourceKind`, `topics`, `importance` and `reason`. `sourceKind` is `feed` (a feed URL of a topic), `news-search`, `llm-search` or `subscription` (an article of a subscribed feed that is a topic source). Runs and candidates are deleted after 30 days.

### Attention

The server points out what the runs went through that you should look at. It works the items out from the run history each time you ask, and calls no model.

| Operation | Purpose |
|---|---|
| `GET /api/v1/attention` | List the items you have not dismissed, as `{ items, count }` |
| `POST /api/v1/attention/dismissals` | Dismiss the item whose `key` the body gives (status 204) |

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/attention"
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"key":"run:42"}' "$API/api/v1/attention/dismissals"
```

| `kind` | When |
|---|---|
| `run-failed` | The latest scheduled run of an enabled category, or its last retry, failed with no retry planned, or stopped at a limit, and no later run succeeded or partly failed |
| `uninterpreted` | An enabled topic is still uninterpreted, and the latest finished run of its category failed to interpret it |
| `empty-search` | A news search (one engine and one query of a topic) returned nothing in its last three attempts, or a topic's web search by the model found no new candidate in its last three and is cut to once a day. Attempts that failed are left out |
| `no-adoption` | An enabled topic, made at least 14 days ago, has had no article written or updated in the last 14 days |
| `google-unresolved` | The last three runs that tried to resolve Google News redirect links resolved none |
| `misses` | An enabled, interpreted topic has three [misses](#misses) or more marked after its last interpretation. A topic waiting to be interpreted is left out |

An item has `kind`, `key`, and the fields that fit its kind: `categoryId`, `categoryName`, `topicId`, `topicText`, `runId`, `runStatus`, `source` (`news-search` or `llm-search`), `engine`, `query`, `since`, the time the state began, and `misses`, how many misses of the topic were marked after its last interpretation. The other fields are `null`.

The `key` names the kind, the target and what set the item off: the failed run, the first of the searches that found nothing, or the third miss after the topic's last interpretation, for example. So a dismissed `misses` item stays hidden while more misses are marked, and comes back when three gather after the next interpretation. A dismissed item stays hidden while that holds, and comes back when something new sets it off. Dismissing the same key again is not an error. Dismissals, and the record of each search behind `empty-search` and `google-unresolved`, are deleted after 30 days.

## Digests

| Operation | Purpose |
|---|---|
| `GET /api/v1/digests` | List the digests, the latest first |
| `GET /api/v1/digests/:id` | Read one digest |
| `POST /api/v1/digests` | Make a digest of the period that ends now, or of a list of articles |
| `POST /api/v1/digests/:id/open` | Record that a reader opened the digest. Answers `{"openedAt":"..."}`, the time it was first opened |
| `POST /api/v1/digests/:id/mark-read` | Mark the unread articles of the digest's period as read. Answers `updated` and `ids`, as `POST /api/v1/articles/mark-read` does |

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" "$API/api/v1/digests"
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"target":{"type":"search","q":"semiconductor","unread":true}}' "$API/api/v1/digests"
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/digests?limit=1&kind=period"
```

The list has `lastFailure`: `{ "at": "...", "message": "..." }` when the latest call of the `digest` task failed and no digest was made since, and `null` otherwise. A digest not made because of a limit or the budget is not a failure.

A digest sums up the generated and feed articles of a period in one call of the `digest` task. The server makes one at the times of `digestSchedule` in the settings, and makes up at start-up for a time missed in the last six hours. A period runs from the end of the last digest of a period to the time the digest is started, at most 24 hours back.

A digest of a list sums up the articles of a list the reader chose instead: the newest articles of the list, at most 200, which the server looks up itself as the list's screen does. The body of `POST` names the list in `target`: `{"type":"mention","name":"..."}` for the articles of a name, `{"type":"search","q":"...","category":1,"feed":2,"unread":true}` for a search, whose `category`, `feed` and `unread` are optional, and `{"type":"starred"}` for the starred articles. Its trigger is `list`, its period runs from its oldest article to its newest, and it is left out when the period of the next digest of a period is worked out. It counts towards `digestsPerDay` like any other digest.

The list answers `items` and `building`, `true` while a digest is being made. `limit` takes 1 to 200 and is 30 by default; `kind=period` leaves out the digests of a list. Each item has `id`, `createdAt`, `periodStart`, `periodEnd`, `trigger` (`schedule`, `catch-up`, `manual` or `list`), `articleCount`, the number of articles the model read, `executiveSummary`, `target`: for a digest of a list its `type` and the `label` the screens show in place of the period, such as `検索：semiconductor（未読だけ）`; `null` for a digest of a period, and `openedAt`: when a reader first opened the digest on a screen, `null` until then. Opening it again keeps the time. The web app marks the entry of digests while the latest digest of a period has none.

`POST /api/v1/digests/:id/mark-read` is for a reader who has read a digest and wants no more of its period. It marks what the digest was made from, without the limit of 200: the unread generated articles created or revised in the period, and the unread feed articles stored in it. A generated article that a follow-up revised after the period stays unread. What filters hide, events that have ended and the articles of a disabled category are left as they are, and hidden duplicates are read with the article kept for them. `POST /api/v1/articles/mark-unread` with the `ids` of the answer undoes it. Status 400 answers a digest of a list, and 404 a digest that does not exist.

One digest adds `executiveLinks`, `sections` and `articles`. A section has `categoryId`, `categoryName`, the name the category had when the digest was made, and `lines`, each with `text`, `articleIds`, the articles it is drawn from, and `links`. Ids the model was not given are dropped before the digest is stored. `articles` gives `id`, `title` and `origin` of the source articles that are still stored, those the executive summary links to among them; an id of a deleted article stays in its line and is missing from `articles`. Digests are deleted after 180 days.

`executiveSummary` is plain text of at most about 2,400 characters, with one paragraph for each category and an empty line between paragraphs. A section has about nine lines. Where the summary or a line speaks of an article, `executiveLinks` and the line's `links` say where: each entry has `start`, `end` and `articleId`, and the words run from `start` up to `end`, not including it, counted in UTF-16 code units as the indices of a JavaScript string are. The links of one text do not overlap. An article a line links to is also among its `articleIds`. A digest made before links were kept has none.

`POST` answers at once. It answers 202 with `{"status":"queued"}` when a digest is started, and 409 while one is being made. It answers 200 with `limit` when the day has made `digestsPerDay` calls for digests, not counting those the provider refused with an HTTP status from 400 to 499, `budget` when the provider of the task costs money and the budget period is used up, and `empty` when the period or the list holds no article; the model is not called then. Digests are never in the RSS output.

### The latest digest for another program

`GET /digests/latest.json` answers the newest digest of a period, for a program that only shows it, such as a dashboard. It is outside `/api/v1` and has a token of its own, sent as a bearer token:

```bash
DIGEST_TOKEN=$(node apps/server/src/main.ts token digest)
curl -s -H "Authorization: Bearer $DIGEST_TOKEN" "$API/digests/latest.json"
```

The digest token is kept in `digest-token` in the configuration directory, made at the first start like the other two. It opens this path and nothing else: the API and the RSS feeds reject it, and this path rejects the API token, the feed token and a token in the query string with status 401. So a program that holds it can read the latest digest and cannot read articles, change settings or make a digest.

The answer has the shape of `GET /api/v1/digests/:id`, with `lastFailure` as the list has it: the latest attempt that failed with no digest made since, or `null`. A digest of a list is never answered, however new. Status 404 answers while no digest of a period is stored. Reading here is not a reader opening the digest: `openedAt` is not set. No model is called, and the answer holds the titles of the source articles and no article content. It is sent with `Cache-Control: no-store`.

A link of the digest names an article by `articleId`; the web app shows that article at `/all/<articleId>`, and the digest itself at `/digests/<id>`.

## Providers

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/providers"
```

`GET /api/v1/providers` returns the configured providers (`name`, `adapter`, `model`, `webSearch`, `billable`) and the provider assigned to each task. It also returns the model calls made today for runs and proposals of selectors (`llmCallsToday`), the summaries made today (`summariesToday`), the calls made today for digests (`digestsToday`, without those the provider refused with an HTTP status from 400 to 499) and the limits (`llmCallsPerRun`, `llmCallsPerDay`, `summariesPerDay`, `selectorProposalsPerDay`, `digestsPerDay`). It returns no credentials. Providers are changed in `config.yaml`, not through the API.

Each provider has `failing`, which is `null` while it answers. Once its latest calls, three or more, all ended without an answer, `failing` holds how many (`calls`), when the first and the last of them were made (`since`, `lastAt`) and what the last failed with (`message`, for example `the provider answered with HTTP status 401`). An answer that does not fit the schema of the task counts as an answer. `failing` lasts until the provider answers a call again; the screens show it above every page.

A provider is `billable` when calling it costs money: today that means the `anthropic` adapter. The server works out the cost of each call from the token counts the API reports and the unit prices of the model. `budget` gives what the current budget period has spent:

| Field | Meaning |
|---|---|
| `periodStart`, `periodEnd` | The first and the last day of the period, as `YYYY-MM-DD`. A period starts at midnight UTC on `limits.budgetResetDay` |
| `spentUsd` | US dollars spent in the period by billable providers |
| `monthlyBudgetUsd` | The budget of one period. Once `spentUsd` reaches it, billable providers are not called |
| `warnRatio` | The share of the budget at which the screens warn |
| `unknownCostCalls` | Calls to billable providers that ended without an answer, such as a timeout. Their cost is unknown and `spentUsd` leaves it out |
| `byTask`, `byProvider` | `spentUsd` split by task and by provider name. A task or provider without a cost in the period has 0 |

These amounts are the server's own estimate from published prices, not the amount Anthropic bills.

### Usage

```bash
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/usage"
```

`GET /api/v1/usage` splits the model calls of the current budget period, from its first day to now, several ways. Money is counted as `budget.spentUsd` counts it; `calls` counts every call, those to providers that cost nothing included. The model is not called to make it.

| Field | Meaning |
|---|---|
| `periodStart`, `periodEnd` | The first and the last day of the budget period, as `YYYY-MM-DD` |
| `elapsedRatio` | The share of the period that has passed, from 0 to 1 |
| `billable` | `false` when no provider costs money. Every amount is then 0, and `calls` tells the usage |
| `monthlyBudgetUsd`, `spentUsd`, `unknownCostCalls` | The same as in `budget` |
| `byCategory` | Every category, in the order of the list, with `calls`, `costUsd` and `unknownCostCalls` of its runs, `articlesCreated` (its generated articles made in the period), `articlesOpened` (those of them the reader opened) and `costPerOpenedUsd` (`costUsd` divided by `articlesOpened`, or `null` when none was opened) |
| `outsideRuns` | `calls`, `costUsd` and `unknownCostCalls` of the calls that belong to no run: summaries, translations, proposals of selectors and digests, and calls whose run was deleted |
| `byDay` | Every UTC day from `periodStart` to today, with `day`, `calls` and `costUsd`. Days without calls have 0. The amounts add up to `spentUsd` |
| `projection` | `projectedUsd`, the money at the end of the period if it goes on at its average pace so far (`spentUsd` divided by the time passed, times the length of the period), and `exceedsBudget`, `true` when that is more than `monthlyBudgetUsd` |

The records of model calls are kept for 30 days, or from the first day of the current budget period when that is earlier, so that the period counts every call. Runs are still deleted after 30 days; their calls then count outside runs.

## RSS

```bash
FEED_TOKEN=$(node apps/server/src/main.ts token feed)
curl -s "$API/rss/all.xml?token=$FEED_TOKEN"
curl -s "$API/rss/security.xml?token=$FEED_TOKEN"
```

`/rss/all.xml` covers every enabled category and `/rss/<slug>.xml` covers one. A feed holds the 50 most recently updated generated articles and leaves out events that have ended. Articles of subscribed feeds are never in it: the server does not pass on what other sites deliver. Each item carries the summary as `description` and the full article as `content:encoded`. The full article holds, in this order, a notice when it is unconfirmed, the event details, the sentence for the reader, the body, and links to every source.
