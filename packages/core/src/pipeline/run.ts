// One run of one category: collect candidates, judge them, group them into stories and write the articles.
// Everything here is ordinary code except the five task calls made through the TaskRunner.
import type { Category, Run, RunFailure, Settings, Topic } from "../api.ts";
import type { Clock } from "../clock.ts";
import {
  findEventByKey,
  insertArticle,
  openEventArticles,
  recentNewsArticles,
  recentTopicHeadlines,
  reviseArticle,
  starredStoryTips,
  type ArticleDigest,
  type EventFields,
} from "../db/articles.ts";
import {
  acceptCandidates,
  insertCandidate,
  isSeenUrl,
  listPending,
  markSeen,
  rejectCandidates,
  setCandidateBody,
  type PendingCandidate,
} from "../db/candidates.ts";
import { getCategory } from "../db/categories.ts";
import { blockedHosts } from "../db/sites.ts";
import { transaction, type Database } from "../db/database.ts";
import { replaceMentions } from "../db/mentions.ts";
import { recentMissTitles } from "../db/misses.ts";
import { finishRun, getRun, lastGoodRunBeforeFailure, startRun } from "../db/runs.ts";
import { recordSearchAttempt, type SearchAttempt } from "../db/search-attempts.ts";
import { getSettings } from "../db/settings.ts";
import { deliveredText, listTopicSourceArticles, recordSummarizedIn } from "../db/topic-sources.ts";
import { applyInterpretation, listTopics } from "../db/topics.ts";
import type { Fetcher } from "../fetch/http.ts";
import { candidateHost } from "../fetch/url.ts";
import { PageFetcher } from "../fetch/pages.ts";
import { LlmLimitError, type CallBudget, type TaskRunner } from "../llm/runner.ts";
import type { TaskIo } from "../llm/tasks.ts";
import { llmSearchedSince } from "../runs/llm-search-reduction.ts";
import { extractArticleOffThread } from "../sources/extract-thread.ts";
import { collectFeed } from "../sources/feed.ts";
import { collectLlmSearch } from "../sources/llm-search.ts";
import { searchNews, type NewsEngine, type NewsSearchResult } from "../sources/news-search.ts";
import type { CollectWindow, RawCandidate } from "../sources/types.ts";
import { startOfLocalDay } from "../time.ts";
import { resolveEvent } from "./events.ts";
import { reasonText, type MarkReasonCode, type ReasonCode } from "./reasons.ts";

export interface PipelineConfig {
  limits: { judgeBatchSize: number; pagesPerRun: number; subscriptionCandidatesPerRun: number };
  newsSearch: { engines: NewsEngine[]; maxResultsPerQuery: number };
}

export interface PipelineDeps {
  db: Database;
  clock: Clock;
  runner: TaskRunner;
  fetcher: Fetcher;
  config: PipelineConfig;
}

const HOUR = 3_600_000;
/** A follow-up within this time of the first publication updates the article; a later one starts a new article. */
const UPDATE_WINDOW_MS = 72 * HOUR;
/** How far back published news articles are offered to the grouping step. */
const FOLLOW_UP_LOOKBACK_MS = 14 * 24 * HOUR;
/** How far back a starred news article keeps its story open to follow-ups beyond `FOLLOW_UP_LOOKBACK_MS`. */
const STARRED_LOOKBACK_MS = 90 * 24 * HOUR;
/** How many articles of starred stories are offered at most on top of the recent ones. */
const STARRED_STORIES_LIMIT = 20;
/** Event announcements appear long before the event, so news search looks this far back for them. */
const EVENT_SEARCH_HOURS = 30 * 24;
/** How far back a news run reaches at most when it makes up for the runs that failed before it. */
export const CATCH_UP_MAX_HOURS = 7 * 24;

interface Context extends PipelineDeps {
  run: Run;
  category: Category;
  settings: Settings;
  now: Date;
  budget: CallBudget;
  pages: PageFetcher;
  failures: RunFailure[];
  stats: { collected: number; rejected: number; created: number; updated: number };
  sources: { attempted: number; failed: number };
  /** The tasks the run asked a model for, the search apart: how often each was asked, and how often it answered. */
  tasks: Map<PipelineTask, { attempted: number; succeeded: number }>;
}

type PipelineTask = "interpret" | "judge" | "cluster" | "write";

/**
 * Asks a model for one task of the run and counts whether it answered. A task refused because an allowance ran
 * out was not asked, so it is not counted.
 */
async function ask<N extends PipelineTask>(ctx: Context, name: N, input: TaskIo[N]["input"]): Promise<TaskIo[N]["output"]> {
  const tally = ctx.tasks.get(name) ?? { attempted: 0, succeeded: 0 };
  ctx.tasks.set(name, tally);
  let output;
  try {
    output = await ctx.runner.run(name, input, ctx.budget);
  } catch (error) {
    if (!(error instanceof LlmLimitError)) tally.attempted += 1;
    throw error;
  }
  tally.attempted += 1;
  tally.succeeded += 1;
  return output;
}

/** What one source brought back. A source other than news search has no redirect links to count. */
type Loaded = NewsSearchResult;

interface Found {
  candidate: RawCandidate;
  topicIds: Set<number>;
  aliases: Set<string>;
  /** The feed article of a topic source that delivered the page, whichever source found it first. */
  feedArticleId: number | null;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Records a failure and carries on, except when an allowance of model calls ran out: that ends the run. */
function fail(ctx: Context, stage: string, target: string | null, error: unknown): void {
  if (error instanceof LlmLimitError) throw error;
  ctx.failures.push({ stage, target, message: message(error) });
}

// ---- 1. interpret ------------------------------------------------------------------------------

async function interpretTopics(ctx: Context): Promise<Topic[]> {
  const ready: Topic[] = [];
  for (const topic of listTopics(ctx.db, ctx.category.id).filter((candidate) => candidate.enabled)) {
    if (topic.interpreted) {
      ready.push(topic);
      continue;
    }
    try {
      // The reader's recent misses go into the interpretation that happens anyway; a miss never asks for one.
      const now = ctx.now.toISOString();
      const output = await ask(ctx, "interpret", {
        topicText: topic.text,
        kind: ctx.category.kind,
        search: topic.search ?? ctx.settings.search,
        misses: recentMissTitles(ctx.db, topic.id, now),
      });
      ready.push(applyInterpretation(ctx.db, topic.id, output, now));
    } catch (error) {
      fail(ctx, "interpret", topic.text, error);
    }
  }
  return ready;
}

// ---- 2 and 3. collect, merge, drop what is settled ---------------------------------------------

async function collect(ctx: Context, topics: Topic[]): Promise<Found[]> {
  const isNews = ctx.category.kind === "news";
  const windowHours = isNews ? catchUpHours(ctx, ctx.category.windowHours ?? 24) : 24;
  const window: CollectWindow = isNews
    ? { since: new Date(ctx.now.getTime() - windowHours * HOUR), hours: windowHours }
    : { since: null, hours: EVENT_SEARCH_HOURS };
  const isSeen = (url: string) => isSeenUrl(ctx.db, ctx.category.id, url);
  const today = startOfLocalDay(ctx.now, ctx.settings.timeZone).toISOString();
  const found = new Map<string, Found>();

  /** A search is recorded with what it returned, so that searches that keep finding nothing can be pointed out. */
  type Searched = { kind: SearchAttempt["kind"]; engine: string | null; query: string };
  const attempt = async (topic: Topic, stage: string, target: string, load: () => Promise<Loaded>, searched?: Searched) => {
    ctx.sources.attempted += 1;
    const record = (ok: boolean, loaded?: Loaded) => {
      if (!searched) return;
      recordSearchAttempt(ctx.db, {
        runId: ctx.run.id,
        topicId: topic.id,
        ...searched,
        ok,
        returned: loaded?.returned ?? 0,
        googleAttempted: loaded?.google.attempted ?? 0,
        googleUnresolved: loaded?.google.unresolved ?? 0,
        createdAt: ctx.now.toISOString(),
      });
    };
    try {
      const loaded = await load();
      for (const candidate of loaded.candidates) {
        const entry = found.get(candidate.url) ?? { candidate, topicIds: new Set<number>(), aliases: new Set<string>(), feedArticleId: null };
        entry.topicIds.add(topic.id);
        for (const alias of candidate.aliases) entry.aliases.add(alias);
        found.set(candidate.url, entry);
      }
      record(true, loaded);
    } catch (error) {
      ctx.sources.failed += 1;
      record(false);
      fail(ctx, stage, target, error);
    }
  };
  const plain = async (load: Promise<RawCandidate[]>): Promise<Loaded> => {
    const candidates = await load;
    return { candidates, returned: candidates.length, google: { attempted: 0, unresolved: 0 } };
  };

  for (const topic of topics) {
    for (const feedUrl of topic.sources.feeds) {
      await attempt(topic, "feed", feedUrl, () => plain(collectFeed(ctx.fetcher, feedUrl, window.since, ctx.settings.timeZone)));
    }
    if (topic.sources.newsSearch) {
      const locale = topic.search ?? ctx.settings.search;
      const { engines, maxResultsPerQuery } = ctx.config.newsSearch;
      for (const query of topic.queries) {
        // Each engine is a source of its own, so one that fails leaves the results of the others.
        for (const engine of engines) {
          await attempt(
            topic,
            "news-search",
            `${engine}: ${query}`,
            () => searchNews({ fetcher: ctx.fetcher, isSeen, engine, maxResultsPerQuery }, query, locale, window),
            { kind: "news-search", engine, query },
          );
        }
      }
    }
    // A search cut to once a day for finding nothing new is left out once it ran that day, by any kind of run.
    if (topic.sources.llmSearch && !(topic.llmSearchReduced && llmSearchedSince(ctx.db, topic.id, today))) {
      await attempt(topic, "llm-search", topic.text, () => {
        if (!ctx.runner.canSearch()) throw new Error("the provider assigned to the search task cannot search the web");
        return plain(collectLlmSearch(
          { runner: ctx.runner, budget: ctx.budget, pages: ctx.pages, isSeen },
          {
            topicText: topic.text,
            criteria: topic.criteria,
            kind: ctx.category.kind,
            windowHours: isNews ? windowHours : ctx.category.windowHours,
            windowDays: ctx.category.windowDays,
            now: ctx.now,
            since: window.since,
            recentHeadlines: recentTopicHeadlines(ctx.db, topic.id),
          },
        ));
      }, { kind: "llm-search", engine: null, query: topic.text });
    }
  }
  if (isNews) collectTopicSources(ctx, topics, window.since!, found, isSeen);

  const unseen = [...found.values()].filter((entry) => !isSeen(entry.candidate.url) && ![...entry.aliases].some(isSeen));
  ctx.stats.collected = unseen.length;

  // The sites the reader blocked in the category: rejected before the date is looked at and before any model sees them.
  const blocked = blockedHosts(ctx.db, ctx.category.id);
  const fresh: Found[] = [];
  for (const entry of unseen) {
    if (blocked.has(hostOf(entry.candidate))) store(ctx, entry, "rejected", reasonText("blocked-site", ctx.settings.outputLanguage), null, "blocked-site");
    else fresh.push(entry);
  }
  if (!isNews) return fresh;

  // News without a publication time cannot be placed in the window: rejected before any model sees it.
  const dated: Found[] = [];
  for (const entry of fresh) {
    if (entry.candidate.publishedAt) dated.push(entry);
    else store(ctx, entry, "rejected", reasonText("no-date", ctx.settings.outputLanguage), null, "no-date");
  }
  return dated;
}

/**
 * How many hours back a news run collects. A run that follows runs that failed or stopped at a limit reaches back
 * to the start of the last run that got through, so that what was published in between is not lost; at most
 * `CATCH_UP_MAX_HOURS`, and never less than the category's own window.
 */
function catchUpHours(ctx: Context, windowHours: number): number {
  const since = lastGoodRunBeforeFailure(ctx.db, ctx.category.id, ctx.run.id);
  if (since === null) return windowHours;
  const missed = Math.ceil((ctx.now.getTime() - new Date(since).getTime()) / HOUR);
  return Math.max(windowHours, Math.min(missed, CATCH_UP_MAX_HOURS));
}

/** The site of a candidate, as it is stored and blocked. */
function hostOf(candidate: RawCandidate): string {
  return candidateHost(candidate.url, candidate.siteUrl);
}

/**
 * Adds the articles the category's topic sources delivered within the window, as candidates of every topic that is
 * ready: the judge has no way to say which topic a page fits. A page another source found already stays one
 * candidate, which gains the topics and remembers the feed article. Nothing is fetched, so no source is counted.
 */
function collectTopicSources(ctx: Context, topics: Topic[], since: Date, found: Map<string, Found>, isSeen: (url: string) => boolean): void {
  if (topics.length === 0) return;
  const articles = listTopicSourceArticles(ctx.db, ctx.category.id, since.toISOString(), isSeen, ctx.config.limits.subscriptionCandidatesPerRun);
  for (const article of articles) {
    const entry = found.get(article.url) ?? {
      candidate: {
        url: article.url,
        aliases: [],
        fetchable: true,
        title: article.title,
        snippet: article.snippet,
        siteName: article.siteName,
        publishedAt: new Date(article.publishedAt),
        sourceKind: "subscription",
      },
      topicIds: new Set<number>(),
      aliases: new Set<string>(),
      feedArticleId: null,
    };
    for (const topic of topics) entry.topicIds.add(topic.id);
    entry.feedArticleId = article.articleId;
    found.set(article.url, entry);
  }
}

/**
 * Saves a candidate whose judgement is settled and remembers its URLs so that it is not judged again. `reasonCode`
 * is the kind of the program's reason; the judge's verdicts have none.
 */
function store(
  ctx: Context,
  entry: Found,
  status: "rejected" | "pending",
  reason: string,
  importance: number | null,
  reasonCode: ReasonCode | null = null,
): void {
  const { candidate } = entry;
  const now = ctx.now.toISOString();
  insertCandidate(ctx.db, {
    categoryId: ctx.category.id,
    runId: ctx.run.id,
    url: candidate.url,
    fetchable: candidate.fetchable,
    title: candidate.title,
    snippet: candidate.snippet,
    siteName: candidate.siteName,
    siteHost: hostOf(candidate),
    publishedAt: candidate.publishedAt?.toISOString() ?? null,
    sourceKind: candidate.sourceKind,
    status,
    reason,
    reasonCode,
    importance,
    topicIds: [...entry.topicIds],
    feedArticleId: entry.feedArticleId,
    now,
  });
  markSeen(ctx.db, ctx.category.id, [candidate.url, ...entry.aliases], now);
  if (status === "rejected") ctx.stats.rejected += 1;
}

// ---- 4. judge ----------------------------------------------------------------------------------

async function judge(ctx: Context, fresh: Found[], topics: Topic[]): Promise<void> {
  const size = ctx.config.limits.judgeBatchSize;
  for (let offset = 0; offset < fresh.length; offset += size) {
    const batch = fresh.slice(offset, offset + size);
    const topicIds = new Set(batch.flatMap((entry) => [...entry.topicIds]));
    try {
      const output = await ask(ctx, "judge", {
          kind: ctx.category.kind,
          outputLanguage: ctx.settings.outputLanguage,
          readerInfo: ctx.settings.readerInfo,
          now: ctx.now.toISOString(),
          timeZone: ctx.settings.timeZone,
          topics: topics.filter((topic) => topicIds.has(topic.id)).map((topic) => ({ id: topic.id, text: topic.text, criteria: topic.criteria })),
          candidates: batch.map((entry, index) => ({
            id: offset + index + 1,
            title: entry.candidate.title,
            snippet: entry.candidate.snippet,
            siteName: entry.candidate.siteName,
            publishedAt: entry.candidate.publishedAt?.toISOString() ?? null,
            topicIds: [...entry.topicIds],
          })),
        });
      transaction(ctx.db, () => {
        for (const judgment of output.judgments) {
          const entry = fresh[judgment.id - 1]!;
          store(ctx, entry, judgment.relevant ? "pending" : "rejected", judgment.reason, judgment.importance);
        }
      });
    } catch (error) {
      // The batch stays unjudged and unseen, so a later run collects and judges it again.
      fail(ctx, "judge", null, error);
    }
  }
}

// ---- 5 and 6. group into stories and select ----------------------------------------------------

interface Story {
  candidates: PendingCandidate[];
  importance: number;
  /** The published article this story continues, if any. */
  existing: ArticleDigest | null;
  /** update: rewrite `existing`. follow: new article that points back to `existing`. new: no earlier article. */
  mode: "new" | "update" | "follow";
}

/**
 * The news articles a new page could be a follow-up to: those updated recently, and the newest article of each
 * story the reader starred within a longer time. An article in both is offered once.
 */
function newsToFollow(ctx: Context): ArticleDigest[] {
  const at = (ms: number) => new Date(ctx.now.getTime() - ms).toISOString();
  const recent = recentNewsArticles(ctx.db, ctx.category.id, at(FOLLOW_UP_LOOKBACK_MS));
  const starred = starredStoryTips(ctx.db, ctx.category.id, at(STARRED_LOOKBACK_MS), STARRED_STORIES_LIMIT, new Set(recent.map((article) => article.id)));
  return [...recent, ...starred];
}

async function groupStories(ctx: Context, pending: PendingCandidate[]): Promise<Story[] | null> {
  const isNews = ctx.category.kind === "news";
  const existing = isNews ? newsToFollow(ctx) : openEventArticles(ctx.db, ctx.category.id, ctx.now.toISOString());

  let groups: Array<{ candidateIds: number[]; existingArticleId: number | null }>;
  if (pending.length === 1 && existing.length === 0) {
    groups = [{ candidateIds: [pending[0]!.id], existingArticleId: null }];
  } else {
    try {
      const output = await ask(ctx, "cluster", {
          kind: ctx.category.kind,
          candidates: pending.map(({ id, title, snippet, siteName, publishedAt }) => ({ id, title, snippet, siteName, publishedAt })),
          existingArticles: existing.map(({ id, title, summary }) => ({ id, title, summary })),
        });
      groups = output.groups;
    } catch (error) {
      fail(ctx, "cluster", null, error);
      return null;
    }
  }

  const byId = new Map(pending.map((candidate) => [candidate.id, candidate]));
  const articles = new Map(existing.map((article) => [article.id, article]));
  const placed = new Set<number>();
  const held = new Set<number>();
  const stories: Story[] = [];
  const build = (candidates: PendingCandidate[], article: ArticleDigest | null): Story => {
    const withinWindow = article !== null && ctx.now.getTime() - new Date(article.firstPublishedAt).getTime() <= UPDATE_WINDOW_MS;
    return {
      candidates,
      importance: Math.max(...candidates.map((candidate) => candidate.importance)),
      existing: article,
      mode: article === null ? "new" : !isNews || withinWindow ? "update" : "follow",
    };
  };

  let invalid = 0;
  for (const group of groups) {
    const members = group.candidateIds.map((id) => byId.get(id));
    const article = group.existingArticleId === null ? null : articles.get(group.existingArticleId);
    const usable = members.every((member) => member !== undefined && !placed.has(member.id) && !held.has(member.id)) && article !== undefined;
    if (!usable) {
      // A group that names something unknown is not trusted: its real candidates wait for the next run.
      invalid += 1;
      for (const member of members) if (member && !placed.has(member.id)) held.add(member.id);
      continue;
    }
    for (const member of members) placed.add(member!.id);
    stories.push(build(members as PendingCandidate[], article ?? null));
  }
  if (invalid > 0) {
    ctx.failures.push({ stage: "cluster", target: null, message: `${invalid} group(s) named an unknown candidate or article` });
  }
  // A candidate the model left out of every group is a story of its own.
  for (const candidate of pending) {
    if (!placed.has(candidate.id) && !held.has(candidate.id)) stories.push(build([candidate], null));
  }
  return stories;
}

function reject(ctx: Context, story: Story, code: ReasonCode, title?: string): void {
  rejectCandidates(
    ctx.db,
    story.candidates.map((candidate) => candidate.id),
    code,
    ctx.settings.outputLanguage,
    ctx.run.id,
    title,
  );
  ctx.stats.rejected += story.candidates.length;
}

/** Why no follow-up is written to an article: a miss first, then stopped follow-ups; null when it has neither. */
function markReason(article: ArticleDigest | null): MarkReasonCode | null {
  if (article?.missed) return "missed-follow-up";
  if (article?.followUpsStopped) return "stopped-follow-up";
  return null;
}

/**
 * Rejects a story that follows up an article the reader marked, naming that article, and says whether it did. Its
 * pages are not written about: the reader does not want the article back as unread, nor a new one after it.
 */
function rejectMarkedFollowUp(ctx: Context, story: Story, article: ArticleDigest | null): boolean {
  const code = markReason(article);
  if (code === null) return false;
  reject(ctx, story, code, article!.title);
  return true;
}

// ---- 7 and 8. fetch pages and write ------------------------------------------------------------

/**
 * The text given to the writer for each page: the extracted body when it can be had; else, for a page a topic source
 * delivered, the content the feed delivered; else the snippet.
 */
async function loadSources(ctx: Context, story: Story) {
  let anyBody = false;
  const sources = [];
  for (const candidate of story.candidates) {
    let text = "";
    if (candidate.fetchable) {
      const page = await ctx.pages.fetchPage(candidate.url);
      if (page.ok) text = (await extractArticleOffThread(page.html, page.url)).text;
    }
    if (text.length > 0) {
      anyBody = true;
      setCandidateBody(ctx.db, candidate.id, text);
    } else if (candidate.feedArticleId !== null) {
      // Longer than a snippet, and what the reader can read too: the article is not marked as written from snippets.
      text = deliveredText(ctx.db, candidate.feedArticleId).trim();
      if (text.length > 0) anyBody = true;
    }
    sources.push({
      title: candidate.title,
      siteName: candidate.siteName,
      url: candidate.url,
      publishedAt: candidate.publishedAt,
      text: text || candidate.snippet || candidate.title,
    });
  }
  return { sources, snippetOnly: !anyBody };
}

async function writeStories(ctx: Context): Promise<void> {
  const pending = listPending(ctx.db, ctx.category.id);
  if (pending.length === 0) return;
  const stories = await groupStories(ctx, pending);
  if (!stories) return;

  const order = (a: PendingCandidate, b: PendingCandidate) =>
    b.importance - a.importance || (a.publishedAt ?? "9").localeCompare(b.publishedAt ?? "9") || a.id - b.id;
  for (const story of stories) story.candidates.sort(order);
  stories.sort((a, b) => b.importance - a.importance || a.candidates[0]!.id - b.candidates[0]!.id);

  const hasReader = ctx.settings.readerInfo.trim().length > 0;
  let storyNumber = 0;
  for (const story of stories) {
    storyNumber += 1;
    if (rejectMarkedFollowUp(ctx, story, story.existing)) continue;
    if (story.importance < ctx.category.minImportance) {
      reject(ctx, story, "below-minimum");
      continue;
    }
    if (story.mode !== "update" && ctx.stats.created >= ctx.category.maxArticlesPerRun) {
      reject(ctx, story, "over-limit");
      continue;
    }

    const { sources, snippetOnly } = await loadSources(ctx, story);
    // Only a model that read the existing article can say what the rewrite adds.
    const existingArticle = story.mode === "update" && story.existing ? story.existing : null;
    let output;
    try {
      output = await ask(ctx, "write", {
          kind: ctx.category.kind,
          outputLanguage: ctx.settings.outputLanguage,
          readerInfo: ctx.settings.readerInfo,
          now: ctx.now.toISOString(),
          timeZone: ctx.settings.timeZone,
          sources,
          existingArticle,
        });
    } catch (error) {
      // The candidates stay pending, so the next run tries this story again.
      fail(ctx, "write", story.candidates[0]!.title, error);
      continue;
    }

    let event: EventFields | null = null;
    if (ctx.category.kind === "event") {
      const resolved = resolveEvent(output.event, {
        now: ctx.now,
        timeZone: ctx.settings.timeZone,
        windowDays: ctx.category.windowDays ?? 7,
      });
      if (!resolved.ok) {
        reject(ctx, story, resolved.reason);
        continue;
      }
      event = resolved.event;
      // The same event found again under another headline: add to its article instead of duplicating it.
      const sameEvent = story.mode === "update" ? null : findEventByKey(ctx.db, ctx.category.id, event.key);
      if (sameEvent) {
        // Found only now, after the writer was asked: the article is still not rewritten.
        if (rejectMarkedFollowUp(ctx, story, sameEvent)) continue;
        story.existing = sameEvent;
        story.mode = "update";
      }
    }

    const content = {
      title: output.title,
      summary: output.summary,
      body: output.body,
      impact: hasReader ? output.impact?.trim() || null : null,
      importance: story.importance,
      unconfirmed: output.unconfirmed,
      snippetOnly,
      event,
      now: ctx.now.toISOString(),
      refs: story.candidates.map((candidate) => ({
        url: candidate.url,
        siteName: candidate.siteName,
        title: candidate.title,
        publishedAt: candidate.publishedAt,
        reason: candidate.reason,
        importance: candidate.judgedImportance,
      })),
      topicIds: [...new Set(story.candidates.flatMap((candidate) => candidate.topicIds))],
    };
    const candidateIds = story.candidates.map((candidate) => candidate.id);
    const feedArticleIds = story.candidates.flatMap((candidate) => (candidate.feedArticleId === null ? [] : [candidate.feedArticleId]));
    const groupKey = `${ctx.run.id}:${storyNumber}`;
    // Names that are not valid are left out: a new article has none, and a rewritten one keeps its earlier names.
    const mentions = output.mentions;
    transaction(ctx.db, () => {
      if (story.mode === "update" && story.existing) {
        // An article found the same only after it was written, as an event under another headline, gets no note.
        reviseArticle(ctx.db, story.existing.id, { ...content, updateNote: existingArticle ? output.updateNote : null });
        if (mentions !== null) replaceMentions(ctx.db, story.existing.id, mentions);
        acceptCandidates(ctx.db, candidateIds, story.existing.id, groupKey, ctx.run.id);
        recordSummarizedIn(ctx.db, feedArticleIds, story.existing.id);
        return;
      }
      const articleId = insertArticle(ctx.db, {
        ...content,
        categoryId: ctx.category.id,
        kind: ctx.category.kind,
        previousArticleId: story.mode === "follow" ? (story.existing?.id ?? null) : null,
      });
      if (mentions !== null) replaceMentions(ctx.db, articleId, mentions);
      acceptCandidates(ctx.db, candidateIds, articleId, groupKey, ctx.run.id);
      recordSummarizedIn(ctx.db, feedArticleIds, articleId);
    });
    if (story.mode === "update") ctx.stats.updated += 1;
    else ctx.stats.created += 1;
  }
}

// ---- the run -----------------------------------------------------------------------------------

export async function executeRun(deps: PipelineDeps, runId: number): Promise<Run> {
  const run = getRun(deps.db, runId);
  const now = deps.clock();
  startRun(deps.db, runId, now.toISOString());
  const ctx: Context = {
    ...deps,
    run,
    category: getCategory(deps.db, run.categoryId),
    settings: getSettings(deps.db),
    now,
    budget: { runId, calls: 0 },
    pages: new PageFetcher(deps.fetcher, { pagesPerRun: deps.config.limits.pagesPerRun }),
    failures: [],
    stats: { collected: 0, rejected: 0, created: 0, updated: 0 },
    sources: { attempted: 0, failed: 0 },
    tasks: new Map(),
  };

  let stoppedBy: LlmLimitError["scope"] | null = null;
  let crashed = false;
  try {
    const topics = await interpretTopics(ctx);
    const fresh = await collect(ctx, topics);
    await judge(ctx, fresh, topics);
    await writeStories(ctx);
  } catch (error) {
    if (error instanceof LlmLimitError) {
      stoppedBy = error.scope;
    } else {
      crashed = true;
      ctx.failures.push({ stage: "run", target: null, message: message(error) });
    }
  }

  const nothingCameIn =
    ctx.sources.attempted > 0 && ctx.sources.failed === ctx.sources.attempted && ctx.stats.created + ctx.stats.updated === 0;
  // A task that was asked for and never answered, with no article to show for the run: its provider is down, and
  // what the run found could not be judged or written. With per-task providers, one of them is enough for that.
  const noTaskAnswered =
    [...ctx.tasks.values()].some((tally) => tally.attempted > 0 && tally.succeeded === 0) && ctx.stats.created + ctx.stats.updated === 0;
  const status = stoppedBy
    ? "stopped_by_limit"
    : crashed || nothingCameIn || noTaskAnswered
      ? "failed"
      : ctx.failures.length > 0
        ? "partial"
        : "succeeded";
  return finishRun(deps.db, runId, {
    status,
    finishedAt: deps.clock().toISOString(),
    stoppedBy,
    collected: ctx.stats.collected,
    rejected: ctx.stats.rejected,
    articlesCreated: ctx.stats.created,
    articlesUpdated: ctx.stats.updated,
    llmCalls: ctx.budget.calls,
    failures: ctx.failures,
  });
}
