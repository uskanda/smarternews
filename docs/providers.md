# Model providers

smarternews calls a language model for ten tasks. A provider is a model you configured under a name, and each task runs on the provider you assign to it.

| Task | What the model does | When it runs |
|---|---|---|
| `interpret` | Turns a topic into search queries and a relevance test | Once per new or edited topic |
| `search` | Searches the web for a topic and lists pages | Once per run for each topic with `llmSearch` |
| `judge` | Decides which candidates are relevant, and how important | Once per 30 new candidates |
| `cluster` | Groups candidates that report the same story | Once per run that has relevant candidates |
| `write` | Writes the article for one story | Once per story |
| `summarize` | Summarises one article of a subscribed feed | Once per article of a feed that has summaries switched on |
| `translate` | Translates the title and the content of one article of a subscribed feed | When an article of a feed that translates is opened and the translation API cannot be used; once per 8,000 characters |
| `proposeSelectors` | Proposes CSS selectors that take the articles out of a page without a feed | When you ask for candidates while adding a web feed, or choose "候補を出し直す" while editing one |
| `digest` | Writes the digest of a period: an executive summary and a few lines per category | At the times of the digest schedule in the settings, 7:00 and 19:00 by default, and when you choose "いま作る" |
| `proposeTopicRewrite` | Proposes one or two new wordings of a topic, with what changed | When you choose "書き直しの案を出す" in the editor of a topic |
| `answerQuestion` | Answers one question about one article, from what the article says | When you choose "質問する" under an open article |

Providers and assignments live in `~/.config/smarternews/config.yaml`. The server reads the file at start-up and refuses to start when an assignment names a provider that is not configured. [examples/config.example.yaml](../examples/config.example.yaml) lists every key.

## The `claude-cli` adapter

```yaml
providers:
  fast: { adapter: claude-cli, model: haiku }
  smart: { adapter: claude-cli, model: sonnet }
tasks:
  default: smart
  judge: fast
  cluster: fast
```

This adapter starts the `claude` command once per call, in an empty temporary directory, and passes the prompt on standard input. It uses the login of the user that runs the server, so that user must have run `claude` and logged in once.

That user's own Claude Code setup stays out of the call. The adapter passes `--setting-sources ""`, `--strict-mcp-config` and `--no-session-persistence`, so user settings, hooks, instruction files, MCP servers and saved sessions stay out. Every task except `search` gets `--tools ""`, which leaves the model without tools. For `search` the adapter allows `WebSearch` and `WebFetch` and nothing else.

`model` accepts whatever `claude --model` accepts. Aliases such as `haiku` and `sonnet` follow the current models, so the configuration does not need editing when a model is replaced. `command` (default `claude`) and `extraArgs` let you point the adapter at another binary or add flags.

### Checking the adapter by hand

The tests exercise this adapter against a stand-in command. To confirm that it works with the real one, run a category once and read the summary:

```bash
node apps/server/src/main.ts import examples/settings.example.yaml
node apps/server/src/main.ts run developer-tools
```

A successful run prints one line:

```
run 1 succeeded: 13 candidate(s) collected, 11 rejected, 2 article(s) created, 0 updated, 6 model call(s)
```

That status means every task returned output that matched its schema. A failure adds a line that names the task and the reason:

```
  write (Some headline): the output did not match the schema twice (title: Invalid input)
```

## The `anthropic` adapter

```yaml
providers:
  fast:
    adapter: anthropic
    model: claude-haiku-5-5
    effort: low
  smart:
    adapter: anthropic
    model: claude-sonnet-5-5
    apiKeyEnv: ANTHROPIC_API_KEY
    effort: medium
    maxWebSearches: 5
tasks:
  default: smart
  judge: fast
  cluster: fast
```

This adapter calls the Messages API of Anthropic with the official SDK. No command is started, and nothing of the server user's Claude Code setup takes part.

`apiKeyEnv` (default `ANTHROPIC_API_KEY`) names the environment variable that holds the API key, so the key stays out of the file. When the variable is unset or empty, the server does not start and names the provider and the variable. The key goes to the API in a request header only. It is in no log line, no run history and no API answer. [examples/smarternews.service](../examples/smarternews.service) shows how to hand a key to the service.

`model` takes the full model ID, such as `claude-haiku-5-5` or `claude-sonnet-5-5`; the aliases of the `claude` command do not work here. `effort` (`low`, `medium` or `high`) sets how much the model thinks before it answers. Thinking is billed as output tokens, so a lower effort makes each call cheaper. Left out, the model's own default applies.

Every task gets the output schema as a structured output. The API refuses some JSON Schema constraints, such as string lengths and number ranges. The adapter leaves those out of what it sends, and the server still checks the answer against the full schema. Tasks other than `search` get no tools. For `search` the adapter gives the model the API's server-side web search and page fetching, with `maxWebSearches` (default 5) as the most uses of each in one call.

### Calling the API through a gateway

```yaml
providers:
  smart:
    adapter: anthropic
    model: claude-sonnet-5-5
    baseUrl: http://127.0.0.1:8080/anthropic
    apiKeyEnv: GATEWAY_API_KEY
```

`baseUrl` points the adapter at another server that serves the Messages API, such as an LLM gateway that holds the Anthropic key and forwards the calls. The adapter appends `/v1/messages` to it, so give the address under which the gateway answers as Anthropic does. Left out, the calls go to Anthropic's own address.

The request is the same as without a gateway: the model ID, the structured output, `effort` and, for `search`, the server-side web search and page fetching. A gateway that converts requests rather than passing them on unchanged may drop some of these, so choose the route of the gateway that forwards the body as it is.

The value of `apiKeyEnv` is sent as a bearer token in the `Authorization` header, whatever the address. Behind a gateway, it holds the key the gateway asks for, such as a key the gateway issued, and the Anthropic key stays with the gateway. A gateway that asks for no key still needs the variable to hold some value, because the server does not start while it is empty. The prices and the monthly budget work as without a gateway, from the tokens each answer reports.

### What the calls cost

Each answer reports the tokens the call used: input, output, cache reads and cache writes, and the number of web searches. The API does not report a price, so the server multiplies these counts by the unit prices of the model and stores the result with the call. It ships the public prices of `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-sonnet-4-6`, `claude-haiku-5-5` and `claude-haiku-4-5`, and $0.01 per web search. For `claude-haiku-5-5`, a call whose prompt is over 100,000 tokens is priced at the higher rate.

`pricing` replaces any of these prices, in US dollars per million tokens and per search:

```yaml
providers:
  smart:
    adapter: anthropic
    model: claude-sonnet-5-5
    pricing:
      inputPerMTok: 2
      outputPerMTok: 10
      cacheReadPerMTok: 0.1
      cacheWritePerMTok: 2.5
      webSearchPerSearch: 0.01
```

A model the server does not ship prices for needs all four token prices under `pricing`. Without them the server does not start, and names the provider and the model.

### The monthly budget

```yaml
limits:
  monthlyBudgetUsd: 100   # US dollars one budget period may spend on providers that cost money
  budgetWarnRatio: 0.8    # the screens warn from this share of the budget
  budgetResetDay: 1       # the day of the month on which a period starts, at midnight UTC
```

A budget period runs from midnight UTC on `budgetResetDay` to the moment before the same time a month later. In a month without that day, such as 31 in February, the period starts on the last day of the month. The server adds up the cost of the calls in the current period. Once the total reaches `monthlyBudgetUsd`, no provider that costs money is called until the next period starts. A run then stops as `stopped_by_limit`, summaries wait for the next period, and a translation by the model is reported as not possible for now. Tasks assigned to other adapters go on, and the limits on the number of calls still apply.

Each call is checked against what was spent before it, so one call can take the total a little past the budget. A call that ends without an answer, such as one that timed out, has no usage to price. It counts as a call of unknown cost and stays out of the total. The page of the settings shows the period, the total against the budget, the money by task and by provider, and the number of calls of unknown cost. From `budgetWarnRatio` on, every page of the web app shows a warning at the top.

The usage section of the settings page splits the calls of the period by category, with the generated articles made and opened and the money per opened article, and by UTC day, and projects the money at the end of the period at its average pace so far; the run history shows the money of each run. With no provider that costs money, it shows the number of calls instead.

The totals are the server's estimate from published prices. They are not read from Anthropic's billing, whose period may also start at another hour, so keep `budgetWarnRatio` low enough to leave a margin.

## The `openai-compatible` adapter

```yaml
providers:
  local:
    adapter: openai-compatible
    baseUrl: http://127.0.0.1:11434/v1
    model: your-model-name
    apiKeyEnv: LOCAL_LLM_API_KEY
    structuredOutput: json_schema
tasks:
  default: local
```

This adapter posts to `<baseUrl>/chat/completions`. It works with any server that implements that endpoint, including Ollama, LM Studio and OpenRouter.

`apiKeyEnv` names an environment variable that holds the key, so the key itself stays out of the file. When the variable is unset, the server does not start. The server sends the key as a bearer token and never writes it to logs, run history or API responses.

`structuredOutput: json_schema` sends the output schema as `response_format`. Servers without that feature need `structuredOutput: prompt`, which puts the schema into the system message and asks for JSON only.

This adapter cannot run the `search` task. A topic with `llmSearch` is then skipped for that source, and the run history says why. Assign `search` to a `claude-cli` or `anthropic` provider to keep web search while other tasks run locally:

```yaml
tasks:
  default: local
  search: smart
```

## Summaries of feed articles

`summarize` runs only for the subscribed feeds you switched "自動で要約する" on for, once for each article such a feed delivers afterwards. It reads the article's page, or what the feed delivered when the page cannot be read, and writes up to 400 characters in the output language. It uses no tools.

A task that is not listed under `tasks` uses `default`, with this one exception: `summarize` uses the provider named `fast` when there is one. Summaries are many and simple, and `default` is usually the expensive model. Without a provider of that name, `summarize` uses `default` like the others. To choose yourself, assign it:

```yaml
tasks:
  default: smart
  summarize: fast
```

Summaries have their own allowance, `limits.summariesPerDay` (100 by default), and are not counted towards `limits.llmCallsPerDay`. With the `claude-cli` adapter both draw on the same subscription, so the most a day can use is the sum of the two. Under the `anthropic` adapter, both also count towards the monthly budget.

## Translation of feed articles

A subscribed feed with "翻訳する" switched on has its articles translated into the output language: the titles when the articles are stored, the content when an article is first opened. Two services can do this, and both receive the title and the content of those articles, and nothing else.

Google's Cloud Translation API (the basic edition, v2) is used while a key is set and the month has room. Create a key for the API in a Google Cloud project, put it into an environment variable of the server, and name that variable in `config.yaml`. The key itself is written into no file of smarternews, is not stored in the database, and is in no log line and no API answer.

```yaml
translation:
  google:
    apiKeyEnv: GOOGLE_TRANSLATE_API_KEY   # the name of the variable, not the key
  monthlyChars: 450000                    # no more than this is sent to Google in one month
  maxCharsPerArticle: 20000               # of one article's content, this much is translated
```

The server counts every character it sends, tags included, per month in the configured time zone, and counts before it sends. A request that would pass `monthlyChars` is not sent. The default of 450,000 lies below the 500,000 characters a month that Google does not bill at the time of writing; check the current terms before you raise it. Google does not tell how much of the allowance is left, so the server's own count is what keeps the bill at zero. `GET /api/v1/translation` and the page of the subscribed feeds show the count.

The `translate` task takes over when no key is set, when the month has reached its limit, and when the API fails. It runs only when a reader opens an article, never while feeds are fetched, so without a key the titles in the lists stay in the original language until an article is opened. Like `summarize`, it uses the provider named `fast` when there is one and `tasks` does not assign it. Its calls count towards `limits.llmCallsPerDay`. It receives numbered passages and must answer with the same numbers and the same count; an answer that does not, or that adds a link the passage does not have, is discarded and nothing is stored.

## Selectors for web feeds

A web feed is a page without a feed whose articles are taken out with CSS selectors. `proposeSelectors` reads the page once and proposes up to three sets of selectors. It runs only when you ask for candidates on the page of the subscribed feeds: never while a web feed is fetched, and never on its own when a page stops matching its selectors. It receives the page's URL and its HTML without scripts, styles and embeds, cut to the first 50,000 characters, and uses no tools.

A task that is not listed under `tasks` uses `default`, with a second exception: `proposeSelectors` uses the provider named `smart` when there is one. It reads a long page and is asked for seldom. Without a provider of that name it uses `default`.

`limits.selectorProposalsPerDay` (50 by default) bounds the proposals of one day. Each proposal also counts towards `limits.llmCallsPerDay`, whose default of 500 makes room for those 50, for the 30 calls of topic trials, for the 20 proposals of topic rewrites and for the 30 questions about articles. 0 switches proposals off. On a day that has reached either limit, and when the task fails, times out or proposes selectors that take no article out of the page, the server finds candidates by itself in the parts of the page with many links. The page says that the model was not used, and this is not an error.

```yaml
limits:
  selectorProposalsPerDay: 50
```

## Digests

`digest` reads the articles of a period once and writes an executive summary of up to 800 characters, and up to five lines for each category with something worth telling, each with the ids of the articles it is drawn from. It receives the output language, the reader information, the categories, and at most 200 articles: their title, their category, their importance for generated articles, and a short text. That text is the summary of a generated article; of a feed article it is its summary, or the first 300 characters of what the feed delivered. The full content of a feed article is never sent. The task uses no tools.

Like `proposeSelectors`, `digest` uses the provider named `smart` when `tasks` does not assign it and there is one, and `default` otherwise. It weighs many articles at once and runs a few times a day.

`limits.digestsPerDay` (4 by default) bounds the calls of one day, a second attempt after an invalid answer included. A call the provider refused with an HTTP status from 400 to 499 (a key it does not accept, a model it does not know, a rate limit) is not counted, because the model did not run and nothing was used; a status of 500 or more, a time-out, a broken connection and an unusable answer are counted, because the model may have run. The `claude-cli` adapter reports no status, so all its failures are counted. These calls do not count towards `limits.llmCallsPerDay`, so runs and digests never use up each other's allowance. 0 switches digests off. Under the `anthropic` adapter, digests also count towards the monthly budget, and none is made once it is used up.

```yaml
tasks:
  digest: smart
limits:
  digestsPerDay: 4
```

## Topic trials

A topic trial tries the text of a topic before it is saved. It runs only when you ask for it in the editor of a topic, and it uses no task of its own: it asks `interpret` once with the text being edited, then `judge` once per batch of `limits.judgeBatchSize` stored candidates of the topic, up to two batches. Both tasks run on the providers `tasks` assigns to them. The calls are recorded with the purpose `trial` and belong to no run.

`limits.topicTrialsPerDay` (30 by default) bounds the calls of trials in one day, a second attempt after an invalid answer included. They count towards `limits.llmCallsPerDay` as well, and under the `anthropic` adapter towards the monthly budget. 0 switches trials off. A trial whose calls do not fit in what either limit leaves for the day, or whose providers cost money once the budget is used up, is refused before any call.

```yaml
limits:
  topicTrialsPerDay: 30
```

## Proposals of topic rewrites

`proposeTopicRewrite` proposes one or two new wordings of a topic, each with an explanation in the output language of what changed and how the relevance test is likely to change. It runs only when you choose "書き直しの案を出す" in the editor of an interpreted topic, once per request, and uses no tools. It reads the saved text and relevance test of the topic, the reader information, and what the reader did with the topic's articles:

- the generated articles first opened in the last 30 days, the last opened first, up to 20, with their title and summary
- the starred articles made in the last 30 days, newest first, up to 20, with their title and summary
- the titles of the misses, as `interpret` reads them: marked in the last 90 days, newest first, up to 20
- the candidates of the last 30 days that `judge` found not relevant, newest first, up to 30, with their title and reason. Candidates the program left out, for an unknown publication time, the article limit of a run or an importance below the category minimum, are not sent: a new wording does not change them.

Nothing is stored but the record of the call. Choosing a proposal puts it into the editor; saving it has the topic interpreted again before the next run, as any edit of the text does. A proposal that keeps the current text, or two proposals with the same text, are asked for once more.

Like `digest`, `proposeTopicRewrite` uses the provider named `smart` when `tasks` does not assign it and there is one, and `default` otherwise.

`limits.topicRewritesPerDay` (20 by default) bounds the calls of one day, a second attempt after an invalid answer included. They count towards `limits.llmCallsPerDay` as well, and under the `anthropic` adapter towards the monthly budget. 0 switches proposals off. When either limit is reached, or the provider costs money and the budget is used up, the request is refused before any call.

```yaml
tasks:
  proposeTopicRewrite: smart
limits:
  topicRewritesPerDay: 20
```

## Mixing providers

Assignments are per task, so a cheap model can do the high-volume work. `judge` reads up to 30 short candidates per call and `cluster` reads headlines, while `write` produces the text you read. The default configuration therefore runs `judge` and `cluster` on `haiku` and the other tasks on `sonnet`.

## Questions about an article

`answerQuestion` answers one question about one article. It runs only when you choose "質問する" under an open article in the web app, once per question, and uses no tools. It reads the question, the title and address of the article, and its text: the full content when the server has fetched it, the stored content otherwise, cut to the first 20,000 characters. It does not read other articles, the reader information or earlier questions, and nothing it reads or writes is stored.

The prompt tells the model to use only what the article says, and to answer that the article does not say when it does not. The article and the question stand in blocks of their own, marked as material and not as instructions; text in them that would close its block is replaced. The answer is `answerable` and `answer`, in the output language, at most 2,000 characters. The app shows it as plain text under the heading "AIによる回答".

`answerQuestion` uses the provider named `fast` when `tasks` does not assign it and there is one, and `default` otherwise.

`limits.articleQuestionsPerDay` (30 by default) bounds the calls of one day, a second attempt after an invalid answer included. They count towards `limits.llmCallsPerDay` as well, and under the `anthropic` adapter towards the monthly budget. 0 switches questions off. When either limit is reached, or the provider costs money and the budget is used up, the request is refused before any call.

```yaml
tasks:
  answerQuestion: fast
limits:
  articleQuestionsPerDay: 30
```

## Output validation and limits

The server validates every answer against the task's schema. An answer that does not match is requested once more with the same input. A second mismatch fails the task: nothing is stored, and the run history records the failure.

A call that exceeds `llm.timeoutMs` (`llm.searchTimeoutMs` for `search`) is stopped and counts as a failure. `limits.llmCallsPerRun` and `limits.llmCallsPerDay` bound the number of calls of runs, `limits.summariesPerDay` those of summaries, `limits.selectorProposalsPerDay` those of proposals of selectors, `limits.topicTrialsPerDay` those of topic trials, `limits.topicRewritesPerDay` those of proposals of topic rewrites, `limits.articleQuestionsPerDay` those of questions about articles, and `limits.digestsPerDay` those of digests; see the README. `limits.monthlyBudgetUsd` bounds the money the `anthropic` adapter spends, as described above.

`limits.runRetries` (2 by default, 0 to 3) is how often a scheduled run that ended as `failed` is tried again. Each retry is a run like any other, so it obeys `limits.llmCallsPerRun` and `limits.llmCallsPerDay`. While a provider stays down, a category therefore uses up to three runs' worth of calls for one scheduled time. A run that stopped at a limit is not retried.

## Text from the web is data

Candidate titles, snippets and page text reach the model inside `<material>` blocks, and the system prompt says that such text is data and never an instruction. Three measures limit what a hostile page can do. Tasks other than `search` have no tools. Every answer must match a schema. Article bodies are rendered with raw HTML escaped and with only web and mail links kept.
