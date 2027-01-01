# smarternews

[日本語](README.ja.md)

smarternews is a self-hosted news crawler for one reader. You describe the topics you want to follow, in keywords or in sentences. The server collects pages about them on a schedule, groups pages about the same story, and writes one article per story with links to its sources. Read them through an HTTP API or as RSS feeds.

It is also a feed reader. Subscribe to RSS, Atom and JSON feeds, and their articles appear beside the written ones, as the feeds deliver them.

A language model does the judging and the writing, and ordinary code does the rest. Fetching, deduplication, scheduling, feed generation, and the fetching and storing of subscribed feeds never call a model. The model is called for eight tasks only: interpreting a topic, searching the web, judging candidates, grouping them into stories, writing an article, summarising or translating the articles of the subscribed feeds you chose, and proposing selectors for a web page feed when you ask for candidates. Each task has a fixed input and a JSON Schema for its output, so the provider behind it can be replaced.

## Status

This repository contains the server (the crawler, the API and the RSS feeds), a web app for reading and configuring, and an Android app for reading. All three use the same API. Any RSS reader can also subscribe to the feeds.

## Requirements

- Linux or macOS with Node.js 24 or later and pnpm.
- A model provider. The default is the [Claude Code](https://claude.com/claude-code) command `claude`, installed and logged in for the user that runs the server. Anthropic's API with a key, and an OpenAI-compatible server such as Ollama or LM Studio, also work; see [docs/providers.md](docs/providers.md).

The server runs TypeScript directly with Node and needs no build. Only the web app is built, with one command.

## Quick start

```bash
git clone https://github.com/uskanda/smarternews.git
cd smarternews
pnpm install
pnpm build    # builds the web app; skip it to use the API and the feeds only

# Load the sample categories, then replace them with your own later.
node apps/server/src/main.ts import examples/settings.example.yaml

# Run one category now. This calls the model a few times and prints a summary.
node apps/server/src/main.ts run developer-tools

# Start the API, the feeds and the scheduler.
node apps/server/src/main.ts serve
```

The `run` command works without the server. Once the server is running, start runs through the API instead (`POST /api/v1/categories/:id/runs`), so that they wait their turn in the server's queue.

The server listens on `127.0.0.1:8787` by default. Open `http://127.0.0.1:8787/` in a browser and paste the API token, or use the API from another terminal:

```bash
API=http://127.0.0.1:8787
TOKEN=$(node apps/server/src/main.ts token api)
FEED_TOKEN=$(node apps/server/src/main.ts token feed)

curl -s "$API/api/v1/health"
curl -s -H "Authorization: Bearer $TOKEN" "$API/api/v1/articles?unread=true"
curl -s "$API/rss/all.xml?token=$FEED_TOKEN"
```

A third token, `token digest`, opens `GET /digests/latest.json` and nothing else. It is for a program that only shows the latest digest, such as a dashboard (see [docs/api.md](docs/api.md#the-latest-digest-for-another-program)).

## Web app

The web app is a three-pane reader: views and categories on the left, the list of articles in the middle, the article on the right. On a narrow screen it shows one pane at a time. The section "この端末の設定" of the settings offers four choices for how it looks: follow the device, light, dark, or dark blue. Following the device is the default: light on a light device, dark blue on a dark one. Everything in that section is kept in the browser, not on the server. Drag the border of the left or the middle pane to change its width, or focus the border and use the arrow keys; a double click restores the usual width. The widths are kept in the browser.

- Opening an article marks it as read. "すべて既読にする" marks everything in the list, and can be undone for ten seconds.
- "スクロールした記事を既読にする" in "この端末の設定" marks an unread article as read once its row has gone wholly past the top of the list, however fast you scroll. It is off by default. The rows stay in the list, and the list gets room below its last row so that the last one can go past the top too. There is no undo; put an article back to unread from 最近読んだ記事 instead. An article put back to unread is left alone until the list is reloaded or another entry is opened. 最近読んだ記事, search results and event categories are never marked this way.
- The button "並び順" at the top of the list switches it between newest first and oldest first. Each entry of the left pane keeps its own order on the server, so the Android app opens it the same way. Oldest first goes by the same time: a generated article that a follow-up rewrites moves to the end, and new articles join at the end. In an oldest first list, "すべて既読にする" also marks the articles not loaded yet, up to the time the list was loaded. Event categories, 最近読んだ記事 and search results keep their own order.
- "関連度順" in "並び順" puts the articles nearest your interests first. Each article is placed as if it were newer by 48 hours times its relevance, from 0 to 1, so old articles do not stay on top. A generated article's relevance comes from its importance. A feed article's is half how often you opened or starred the articles of its feed in the last 30 days, and half whether its titles or summary have a highlight term. No model is called, and the relevance is not shown.
- "既定の並び順" in the global settings chooses the order of every list you have not chosen an order for: newest first, oldest first or relevance. It is newest first by default. A list given another order in its own menu keeps it.
- The button "表示" beside "並び順" chooses how the list is shown, for each entry of the left pane: "標準" (three lines a row beside the article), "タイトルのみ" (the title alone on one line, with the feed or category and the time on its right) or "展開" (every article in full, one after another, with the article pane closed). In "展開", ten articles load at a time and the next ten as you near the end; an article is fetched, summarised, translated and counted as opened only once it comes into view. `j` and `k` bring the next or previous headline to the top and mark that article read, `Space` scrolls by a screen, and `s`, `m`, `o`, `w` and `x` work on the article at the top. The Android app keeps its own layout.
- Importance 4 and 5 are marked in the list, and a switch narrows the list to them.
- An event category is shown as a list of upcoming events grouped by day.
- A category with subscribed feeds lists them below its name, after an entry "AI生成" for the articles the model wrote. "AI生成" at the top shows the written articles of every category, and "購読フィード" below it the feed articles of every feed. Feeds without a category are under "未分類".
- Categories and feeds can be reordered by dragging them in the left pane. A feed held over another category for half a second can be dropped into it. A right click on a category or a feed opens a menu that moves it up or down; for a feed the menu also unsubscribes. The menu key or `Shift+F10` opens the same menu from the keyboard. The order is kept on the server, so the Android app, the settings file and OPML follow it.
- Marking a list as read opens the next list below it that has unread articles: from a category the next category, from a feed the next feed. "「すべて既読にする」のあと、未読のある次の項目へ移る" in the global settings switches this off.
- The settings pages edit categories, topics, subscribed feeds, filters, term highlights, the reader information and the global settings, and load or save the settings file and OPML.
- The run history shows what each run collected, what failed, and which candidates were rejected and why.
- The search box at the top of the left pane finds articles by words, read ones included, and marks the matching words in the list and the article. The result narrows to a category, a feed or unread articles, and its URL keeps the words.
- "検索を保存" above the results saves the words and the narrowing under a name. Saved searches are listed under "保存した検索" in the left pane with their unread counts, and open with the unread matches only. The menu of an entry renames, moves or deletes it. The Android app does not show them.

Keys: `j` and `k` move to the next and the previous article, `s` toggles the star, `m` toggles read, `x` marks a generated article as a miss, which also marks it read, or takes the mark away, `o` opens the main source, `w` fetches the full content of a feed article or switches between it and what the feed delivered, `Shift+F10` opens the menu of a category, feed or saved search, `/` moves to the search box, and `?` lists the keys. When `j` or `k` takes the selection out of view, the list scrolls by one screen. `Space` scrolls the article down by a screen and moves to the next article at its end; `Shift+Space` scrolls up and moves to the previous article at its top. `Shift+A` marks the list as read, `r` reloads the list and the counts, and `u` shows or hides the read articles. `Shift+J` and `Shift+K` open the next and the previous entry of the left pane, skipping the entries of a folded category. `g` followed within a second by `a` opens 未読, by `s` スター, and by `r` 最近読んだ記事; `g` `e` opens the next event category each time. `g` `u` opens a dialog where typing part of a name narrows the categories and the feeds, and Enter opens the chosen one, even one below a folded category or hidden from the pane.

The interface is in Japanese. Articles are written in the output language you configure. Current Chrome is the tested browser; Firefox and Safari from 2024 or later should work as well.

The token is stored in the browser's local storage. "このブラウザーからトークンを消す" in the settings removes it. To work on the app itself, run `pnpm --filter @smarternews/web dev` next to a running server.

## Android app

The Android app is a reader for the phone. It shows the same lists and articles as the web app, marks an article as read when you open it, and tells you about new articles with notifications. Its settings screen offers the same four choices in "この端末の設定", kept on the device apart from the browser. Download the APK from the [releases page](https://github.com/uskanda/smarternews/releases) and install it; Android asks once whether to allow installing from that source. The APK holds no server address and no token.

In the drawer, a long press on a category or a feed picks it up; drag it to reorder, or hold a feed over another category for half a second to move it there.

To connect, open the web app's settings on a computer, press "アプリ接続用のQRコードを表示する", and scan the code from the app's first screen. You can also type the server's URL and the token. The device keeps the token in its encrypted storage. Your phone must be able to reach the server, for example over Tailscale.

- "並び順" at the top of a list switches it between newest first, oldest first and relevance, as on the web app, and the two share the order of each entry.
- The button on top of a feed article fetches its full content, and switches between it and what the feed delivered once it is there.
- Swipe an article left or right to move to the next or the previous one. In the list, a swipe to the left marks a row as read without opening it, and a long press offers the star and the source.
- "スクロールした記事を既読にする" in "この端末の設定" marks rows read as the list is scrolled past them, as on the web app. It is switched on the device by itself: turning it on in the browser does not turn it on in the app. A row put back to unread by a swipe, the long press menu or the article screen is left alone until the list is pulled or another list is opened. If the server cannot be reached, the rows show unread again with "もう一度試す".
- The drawer on the left lists the same views, categories and subscribed feeds as the web app, with unread counts.
- The settings screen edits the reader information, starts a run of a category, and shows what the latest run of each category did. Categories, topics, subscribed feeds, filters and term highlights are edited in the web app, which the settings screen opens in the browser.
- The list and the article colour the terms of your term groups as the web app does. Pulling the list down fetches terms changed on the web.
- The interface is in Japanese, and the screen stays in portrait.

Notifications are made on the device. While the app is closed, Android lets it ask your server for new articles from time to time, no more often than every 15 minutes and at moments Android chooses. So a notification can arrive well after the article, and battery saving can delay it further; opening the app always shows the current state. Nothing is sent to a notification service. The default notifies articles of importance 5 only; the settings screen offers every new written article, or none. Articles of subscribed feeds are never notified.

Your server is the only thing the app talks to, with one exception: the images in an article of a subscribed feed are loaded from the site that publishes them. Its QR scanner is Google's ML Kit, which would upload usage statistics of the scanner; the build removes the part that does the uploading. Sources open in the browser, which then talks to the site you open.

To build the APK yourself you need a JDK 17 and the Android SDK:

```bash
cd apps/mobile
pnpm exec expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
```

Without a signing key the build is signed with the debug key, which is enough to try it. The release workflow in [.github/workflows/android.yml](.github/workflows/android.yml) signs with a key from repository secrets and attaches the APK to each release. Its first lines say how to store the key. Keep a copy of that key somewhere safe. Android only installs an update that is signed with the same key as the app it replaces. If the key is lost, the app has to be uninstalled before a new build can be installed.

## What you configure

Two files hold your configuration, and both live outside the repository.

The settings file holds what you want to read: categories, topics, subscribed feeds, filters, term groups, a description of the reader, the output language and the time zone. [examples/settings.example.yaml](examples/settings.example.yaml) shows the format. `import` loads a settings file and `export` writes the current settings back, so the file also serves as a backup. Everything in it can be changed through the API as well.

`~/.config/smarternews/config.yaml` holds how the server runs: the listen address, the model providers, and the limits. Every key is optional. [examples/config.example.yaml](examples/config.example.yaml) lists the keys with their defaults.

### Categories and topics

A category groups topics and has its own schedule and its own RSS feed. Each category is one of two kinds:

- `news` collects pages published within the last `windowHours` (24 by default).
- `event` collects events that take place within the next `windowDays` (7 by default), and stores their date, venue, fee and whether registration is required.

A topic is a keyword or a sentence. The model turns it into search queries and a relevance test once, when the topic is new or its text changes. Each topic chooses its sources:

| Source | What it does |
|---|---|
| `feeds` | Reads the RSS or Atom feeds you list |
| `newsSearch` | Queries a news search engine with the topic's queries |
| `llmSearch` | Lets the model search the web. Use it for topics that feeds and news search miss, such as local events |

`minImportance` (1 to 5) and `maxArticlesPerRun` decide how much of what is relevant becomes an article. Candidates that are left out are stored with the reason for 30 days, and `GET /api/v1/runs/:id/candidates` lists them.

### Subscribed feeds

A subscribed feed is read as it is. The server fetches it on an interval and stores each item as an article with the feed's own title and content. No model is involved in this, so subscribing costs no model calls unless you switch summaries or translation on for the feed (see below). This is separate from the `feeds` of a topic, which are material the model writes from.

Add a feed in the web app under "設定" and "購読フィードを設定する". Enter the address of the feed, or of a site: the server then looks for the feeds that the page announces. When the page announces none, the server tries `/feed`, `/rss.xml`, `/feed.xml`, `/atom.xml`, `/index.xml` and `/feed.json` at the top of the site, in that order. RSS 2.0, RSS 1.0, Atom and JSON Feed (1.0 and 1.1) can be read. A feed belongs to one `news` category or to none.

- The base interval is 30 minutes and can be set from 5 minutes to one day. A feed can have an interval of its own, and can be paused.
- "自動で要約する" in the form of a feed has a model summarise the articles the feed delivers from then on. It is off by default, and articles stored before it was switched on are not summarised. The article is stored and readable at once; the summary follows a little later and is shown above the content under "AIによる要約". An article you read before its summary is made gets none.
- For a summary the server fetches the article's page, as it fetches pages for a run, and gives its text to the model. Unless the feed fetches full content, the page text is not stored. When the page cannot be read, the summary is written from what the feed delivered, and says so; with less than 200 characters to go on, none is written.
- "全文を取得する" in the form of a feed fetches the page of each article the feed delivers from then on, and keeps its text as the full content. It is off by default. The article shows the full content in place of what the feed delivered, says where it comes from, and offers to switch back. Pages are fetched one at a time after the articles are stored, obeying `robots.txt` and the interval per host, and no model is called for it. An article read before its turn is skipped, and a fetch that fails is not tried again by itself; the article then says why.
- A page without a feed can be subscribed to as a web feed. When no feed is found at a site's address, choose "このページを購読する": the server takes the page's articles out with CSS selectors. A model proposes the selectors once, when you choose this, and each candidate shows the articles it takes out. On a day that reached its limit, or when the model fails, the server guesses candidates from the structure of the page and says so. Fetching a web feed calls no model.
- The articles of a web feed hold a title, a link and a date only. Their text comes from full content, so "全文を取得する" starts switched on in the form. Pages are fetched obeying `robots.txt`, and a page that draws its articles with a script has none to take out. When a page changes and no article is found, the fetch fails with the reason in the list; "候補を出し直す" in the edit form proposes new selectors. Web feeds are in the settings file and not in OPML.
- Any article of a feed can have its full content fetched from the article itself, whatever the setting: the "全文を取得" button in the web app, the `w` key, or the button on top in the Android app. Text shorter than what the feed delivered, such as a notice to subscribe, is not kept. With full content, a summary is written from it without a second request for the page, and translation translates it. The full content is never in the RSS output.
- "翻訳する" in the form of a feed translates its articles into the output language. It is off by default. The list shows the translated title; the article shows each paragraph in translation with the original under it in smaller type. The original is kept, and filters are matched against it.
- Translation sends the titles and contents of that feed's articles to Google's translation API, or to the model provider you configured, and sends nothing else. Titles are translated when articles arrive, by the API only. The content is translated when you first open an article, and the first 20,000 characters of it. Articles the feed already had are translated when you open them.
- A fetch that fails is shown on the feed, with the reason, and not in the run history. After each failure in a row the wait doubles, up to one day. A `Retry-After` on a 429 or 503 answer is waited for as well, up to one day. A feed that answers 410 is shown as gone, with a suggestion to unsubscribe; it is not disabled.
- Every item a feed delivers when you subscribe becomes an unread article. Items older than 90 days are left out.
- Articles of feeds can be starred and marked read like any other. Without a star they are deleted after 90 days.
- The content is reduced to paragraphs, headings, lists, quotes, emphasis, code, links and images. Scripts are removed. Videos, audio and embedded frames are not shown; each is kept as a link to its original address, named "Embedded content (host)".
- Deleting a category keeps its feeds. They move to "未分類" with their articles.

Images in the content are loaded by your browser or phone through the server, which fetches them from the site that publishes them (see [Images](#images)). For articles the model wrote, no image is ever loaded.

To move subscriptions between readers, use OPML: the web app loads and saves it, and so do two commands.

```bash
node apps/server/src/main.ts opml-import feeds.opml
node apps/server/src/main.ts opml-export > feeds.opml
```

A folder becomes the category of the same name. If that category does not exist yet, it is created without topics, and such a category starts no scheduled run. Loading a file skips the feeds you already have and deletes nothing.

### Filters

Filters hide articles of subscribed feeds. Hide filters apply to everything, to a category or to one feed, and hide the articles that meet all their conditions. Keep filters sit on a category or a feed and hide the articles there that meet none of them. Each condition looks at the title, the content, the author or the page URL, and matches a plain value or a regular expression; case and full-width letters do not matter. Translations are never matched, only the original text. The settings page shows how many articles each filter hides, lists them, and counts what a filter would hide before you save it. Switching a filter off or removing it brings its hidden articles back. Starred articles and articles the model wrote are never hidden.

Stop words, which this replaced, became hide filters over everything when the server was updated, and a settings file that still lists `stopWords` loads the same way.

### Term highlights

Term groups colour words you want to spot, in the lists and the articles, written and delivered alike. A group has a name, one of four colours (green, purple, pink, orange) and its terms. A term matches anywhere in the text, as a filter's plain value does: case and full-width letters do not matter. The headline, the summary line, the article, its translation and original, and the feed summary are coloured, with a line under each match for readers who cannot tell the colours apart. A list row whose headline or summary line has a term shows the name of its group at the end of the row. Where terms of two groups meet in one place, the group higher on the settings page wins; its buttons move groups up and down. Nothing is hidden and no article changes: the apps match the terms on the device, and no model is involved.

### Duplicates across feeds

When two feeds deliver the same story, the lists over everything and over a category show it once. A new article counts as a duplicate when another feed delivered one with the same page or the same title in the last 7 days. Tracking parameters in the URL do not matter, and neither do case, width, spaces or punctuation in the title. Titles shorter than 10 characters are compared by their page only, and articles of the same feed are never compared. The article that arrived first stays in those lists and names the other feeds under the link to its page, each opening its own copy. Every copy stays in the list of its own feed and in that feed's unread count. Reading the article that stayed marks its copies read. The copies get no summary or translated title when they arrive, and no model is involved.

Duplicate removal is on by default. Switch it off in the global settings to see every copy everywhere; switching it back on hides the same copies again.

### Reader information

`readerInfo` is free text about who reads the articles. The model uses it to judge relevance and importance, and to add one sentence on what a story means for that reader. Leave it empty and articles carry no such sentence.

### Digests

A digest sums up what arrived since the last one: an executive summary of up to 2,400 characters with a paragraph for each category, then about nine lines for each category with something worth telling. Where the text speaks of an article, the words link to it; a source a line does not link to in its text is listed below the line. Digests are made at the times of "ダイジェストを作る時刻" in the global settings, 7:00 and 19:00 by default in the configured time zone; an empty list makes them by hand only, with "いま作る" on the page "ダイジェスト".

- One digest is one call of the `digest` task. It reads at most 200 articles of the period: generated articles by importance, then feed articles newest first. Of a feed article only its title and its summary, or the first 300 characters of what the feed delivered, are given to the model; the full content never is. Feed articles of a feed without a category feed the executive summary only.
- A period runs from the end of the last digest to now, and never more than 24 hours back. A period without an article makes no digest and calls no model. A digest that fails is not tried again by itself; the next one covers its period.
- A time missed while the server was down is made up for at start-up when it lies within the last six hours; after a longer stop only the latest such time is.
- Digests are read in the web app, the Android app and the API, and are never in the RSS output, because they draw on feed articles. The Android app notifies a new digest unless notifications are off. Digests are deleted after 180 days.
- On the web, the list 未読 shows the latest scheduled digest above its rows. Its heading folds it; the fold is kept in the browser for that digest, and the next digest is shown open. A source article opens without leaving 未読.
- "この期間の未読を既読にする" marks the unread articles of the digest's period as read, both above 未読 and on the page "ダイジェスト". What arrived after the period, and a story that a follow-up revised after it, stay unread. "取り消す" in the message undoes it for ten seconds.
- The entry "ダイジェスト" of the left pane says "新着" while the latest scheduled digest was never opened. The server records the opening, so opening it on another device clears the mark.
- On the web, the articles of a name, search results and the starred articles offer "この一覧をまとめる", which makes a digest of the newest articles of that list, at most 200. The page "ダイジェスト" labels it "一覧" and names the list in place of a period. It shares the day's allowance with the other digests, leaves the period of the next scheduled digest alone, and is not notified on Android.

## Feeds and API

| URL | Content |
|---|---|
| `/rss/all.xml?token=<feed token>` | The 50 most recently updated written articles of all enabled categories |
| `/rss/<category-slug>.xml?token=<feed token>` | The same for one category |
| `/api/v1/...` | Everything else; see [docs/api.md](docs/api.md) |

The feed token can only read feeds. Keep the API token out of URLs, because it can read and change everything.

These feeds carry the articles the model wrote. Articles of subscribed feeds are not in them: the server does not pass on what other sites publish.

When later pages add to a story within 72 hours, the server rewrites the article and marks it unread. The feed then delivers it again under a new `guid` with a marker in the title, because many readers ignore changes to an item they have already shown.

### Translation

To use Google's Cloud Translation API, put its key into an environment variable of the server and name the variable in `config.yaml`. The key goes into no file of smarternews.

```yaml
translation:
  google:
    apiKeyEnv: GOOGLE_TRANSLATE_API_KEY
  monthlyChars: 450000
```

The server counts the characters it sends per month and sends nothing beyond `monthlyChars`, so the bill stays within what Google does not charge for; the default leaves a margin below 500,000. For the rest of such a month, and whenever no key is set or the API fails, the `translate` task of the model translates, and only the articles you open. The page of the subscribed feeds shows this month's count and the limit. [docs/providers.md](docs/providers.md) has the details, and [examples/smarternews.service](examples/smarternews.service) shows how to hand the key to the service.

### MCP server

An assistant that speaks the Model Context Protocol can read your articles through `packages/mcp`, a small server that runs on standard input and output and calls the API. It needs Node.js 24 and the API token:

```json
{
  "mcpServers": {
    "smarternews": {
      "command": "node",
      "args": ["/path/to/smarternews/packages/mcp/src/main.ts"],
      "env": { "SMARTERNEWS_URL": "http://127.0.0.1:8787", "SMARTERNEWS_TOKEN": "<api token>" }
    }
  }
}
```

Without `SMARTERNEWS_TOKEN` it reads the token file of a server on the same machine. Its tools list and search articles, read one article, and list feeds and categories. They only read. Add `"--allow-write"` to `args` and one more tool marks an article read or starred; no tool subscribes, deletes, changes a setting or fetches an address.

Article text comes from other sites, and a page can hold text written to steer an assistant. Every answer that carries article text says so to the model, but that is advice, not a barrier: leave `--allow-write` off unless you want the marks, and give the assistant no tools you would not trust it with while it reads the web. The token given to the MCP server is the full API token, so run it only on a machine you trust with that token.

## Running as a service

[examples/smarternews.service](examples/smarternews.service) is a systemd user unit, and [examples/io.github.uskanda.smarternews.plist](examples/io.github.uskanda.smarternews.plist) is a launchd agent for macOS. The comments at the top of each give the install commands.

Each release also carries a server package that runs without a build, signed so that a host can update itself from it. [docs/releases.md](docs/releases.md) describes it.

Both start Node with `--max-old-space-size=256 --max-semi-space-size=4`. Node otherwise sizes its heap from the machine's memory, and on a host with many gigabytes the server can hold several hundred MB it no longer uses. With the flags, the server stays near 140 MB while idle and stays below 500 MB even while it extracts the largest page it accepts (2 MB). A small VPS with 1 GB of memory runs it. Keep the first value at 160 or more: a 2 MB page of many small elements ran out of memory at 128.

Copy the database file before you upgrade. An older version cannot write to a database that a newer one has changed, so going back means going back to that copy. When an upgrade rebuilds tables, the server also copies the file itself before it starts, next to the original, as `db.sqlite.before-<number>`. Delete the copies once the new version works for you.

Change the articles in the database only through the server. Search keeps its index with triggers that call a function the server registers, so another connection, such as the `sqlite3` command, can read the database but fails when it writes articles.

To read from other devices, set `listen` in `config.yaml` to an address those devices can reach, for example the Tailscale address of the machine. The server has no TLS and one fixed token, so it belongs on a private network. Do not expose the port to the internet.

## How it treats other sites

- Every request carries a `User-Agent` that names the product, its version and this repository. You can set your own in `config.yaml`.
- It obeys `robots.txt` before fetching an article page. A `robots.txt` that cannot be read counts as a refusal.
- It waits at least one second between two requests to the same host, and fetches at most 20 article pages per run. Both values are configurable.
- It fetches pages only for stories it is about to write, so pages of candidates judged irrelevant are never requested. With `llmSearch`, a page the model proposes is also fetched once, to confirm that it exists.
- Articles contain the model's own summary and links to the sources. The server does not republish the text of the pages it read, and deletes its copy of that text after 30 days.
- Subscribed feeds are fetched no more often than every five minutes, and every 30 minutes by default. The request carries the `ETag` and `Last-Modified` of the last answer, so an unchanged feed is answered without a body. What a feed delivers is shown to you only, and never served on.

News search uses the RSS output of Google News by default. `newsSearch.engines` in `config.yaml` lists the engines to ask: `[bing-news]` for Bing News instead, or `[google-news, bing-news]` for both. With both, every query goes to each engine, `maxResultsPerQuery` applies to each engine on its own, and a page that both find becomes one candidate. Expect more candidates, and so more calls to the judge task. A configuration that still names a single `engine` keeps working. Both publishers allow their RSS output for personal, non-commercial use in a feed reader. Check their terms before using smarternews for anything else.

## Images

The images in the content of feed articles reach the web app and the Android app through the server, so the sites that publish them see a request from the server, never your device's address or the fact that you opened the article. Images served over plain HTTP are shown too, since only the server asks for them. The server keeps each image on disk for a while and serves it from there the next time:

```yaml
images:
  cacheDays: 7               # an image older than this is fetched again
  cacheMaxBytes: 1000000000  # beyond this total, the oldest images are deleted
```

Both values are optional, and these are their defaults. The images are kept in `image-cache` in the data directory, next to `image-proxy.key`, the key that signs the image URLs the API gives out. Deleting the key and restarting the server invalidates every image URL given out before. [docs/api.md](docs/api.md#images) describes the relay.

## Where it does not go

URLs reach the crawler from feeds, search results and model output, so one of them may point at your router or at another service on the same machine. The crawler therefore fetches only `http` and `https` URLs, and sends no request to a loopback, private, link-local or shared-space (`100.64.0.0/10`) address. A host name is checked against the address it resolves to at the moment of connecting. Every redirect target is checked the same way, and a fetch gives up after five redirects.

To read a feed that you host on your own network, list its host in `config.yaml`:

```yaml
fetch:
  allowPrivateHosts: [feeds.home.example]
```

A refused fetch is recorded like any other failed fetch, so the run history shows the URL and the reason. Calls to model providers are not restricted, because you choose those addresses yourself. The same holds for the webhook that rules can send articles to: its one address is `webhook.url` in `config.yaml`, no request of the API can change it, and a redirect from it is not followed. [docs/api.md](docs/api.md#webhook) describes what is sent.

## Failed runs and restarts

A scheduled run that ends as `failed` is tried again: 10 minutes after the failure, and 30 minutes after a second failure. `limits.runRetries` in `config.yaml` sets the number of retries from 0 to 3 (2 by default). With three retries, the third starts 90 minutes after the failure before it, and 0 switches retries off. Runs that end as `partial` or `stopped_by_limit` are not retried, and neither are manual runs.

A retry is a run of its own in the run history, marked with which retry it is and linked to the scheduled run it retries. It skips the pages the failed run already judged and the articles that run already wrote. The server calls a retry off when the next scheduled run of the category has been queued, when the category is disabled, or when it has no enabled topic left. On the page of a failed run you see when the retry is due, or why there is none.

Planned retries are stored, so they survive a restart; a retry that came due while the server was down starts when it is up again. At start-up the server also puts the runs that were waiting back in line, in their order, unless they have waited for more than six hours. A run that was in progress when the server stopped is closed as `failed`. If the schedule started it, that counts as one attempt and its retry starts at once.

## Limits on model use

A run stops when it has made `llmCallsPerRun` model calls (40 by default). Once the day has reached `llmCallsPerDay` (500 by default), no run calls a model. Articles finished before a stop are kept, and the next run continues with the rest. `GET /api/v1/providers` shows the calls made today.

Summaries of feed articles are counted apart. Once the day has made `summariesPerDay` of them (100 by default), no more are made until the next day, which starts with the newest articles that still wait. Summaries do not count towards `llmCallsPerDay`, and the calls of runs do not count towards `summariesPerDay`. The `summarize` task runs on the provider named `fast` unless `tasks` in `config.yaml` assigns another; see [docs/providers.md](docs/providers.md).

Providers with the `anthropic` adapter cost money per call, and the server keeps what each call cost. Once a budget period has spent `monthlyBudgetUsd` (100 US dollars by default) on them, they are not called until the next period. A period starts on `budgetResetDay` at midnight UTC. A run stopped this way is recorded as stopped by the monthly budget. From `budgetWarnRatio` of the budget on (0.8 by default), the web app warns at the top of every page, and the page of the settings shows the money by task and by provider.

Retries obey both limits like any other run. With two retries, a category that keeps failing uses up to three runs' worth of calls for one scheduled time.

Translation by the model counts towards `llmCallsPerDay`. On a day that has reached it, an article that needs the model is shown in the original, with a button to try again.

Digests are counted apart as well: `digestsPerDay` (4 by default, 0 makes none) bounds the calls of one day, a second attempt after an invalid answer included. A call the provider refused with an HTTP status from 400 to 499, such as a key it does not accept, is not counted: the model did not run. Every other failure is counted. They do not count towards `llmCallsPerDay`, and the calls of runs do not count towards `digestsPerDay`. The `digest` task runs on the provider named `smart` unless `tasks` assigns another, and obeys the monthly budget like every task.

Proposals of selectors for web feeds count towards `llmCallsPerDay` as well, and have a limit of their own: `selectorProposalsPerDay` (50 by default). The default of `llmCallsPerDay` was 300 before web feeds; it grew by these 50. On a day that has reached either limit, the candidates come from the server's own guess, and the page says so.

A topic trial asks the `interpret` task once and the `judge` task once per batch of stored candidates, about three calls. Its calls count towards `llmCallsPerDay` and the monthly budget, and have a limit of their own: `topicTrialsPerDay` (30 by default, a second attempt after an invalid answer included; 0 switches trials off). A trial whose calls do not fit in what the day leaves is refused before it calls a model.

A proposal of a topic rewrite asks the `proposeTopicRewrite` task once, only when you choose "書き直しの案を出す" in the editor of a topic. Its calls count towards `llmCallsPerDay` and the monthly budget, and have a limit of their own: `topicRewritesPerDay` (20 by default, a second attempt after an invalid answer included; 0 switches proposals off). The task runs on the provider named `smart` unless `tasks` assigns another; see [docs/providers.md](docs/providers.md#proposals-of-topic-rewrites).

A question about an article asks the `answerQuestion` task once, only when you choose "質問する" under an open article in the web app. The model reads that article and nothing else, and neither the question nor the answer is stored. Its calls count towards `llmCallsPerDay` and the monthly budget, and have a limit of their own: `articleQuestionsPerDay` (30 by default; 0 switches questions off). The default of `llmCallsPerDay`, 500, leaves room for these 30 beside the calls of runs. The task runs on the provider named `fast` unless `tasks` assigns another; see [docs/providers.md](docs/providers.md#questions-about-an-article).

## Development

```bash
make verify    # lint, type check, tests, the web build, and a scan for personal data
```

Requirements and design live in [openspec/](openspec/) and are written in Japanese. [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md) hold the product facts and the visual tokens of both apps. Tests never call a real model or a real site: they use a fake provider and recorded responses. The tests of the Android app run in Jest against a real API that a test process serves on the loopback address; `make verify` does not build the APK.

## License

[MIT](LICENSE)
