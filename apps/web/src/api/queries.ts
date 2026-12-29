import type {
  AnnotationList,
  Article,
  ArticleList,
  ArticleListQuery,
  ArticleNote,
  ArticleSearchQuery,
  ArticleSummary,
  AttentionList,
  Counts,
  Digest,
  DigestList,
  DigestSummary,
  Feed,
  Highlight,
  HighlightCreate,
  ListViews,
  ListViewUpdate,
} from "@smarternews/core/api";
import { isInfrequentFeed } from "@smarternews/core/api";
import {
  hashKey,
  partialMatchKey,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { createTermMatcher, withViewChange, type TermMatcher } from "@smarternews/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../app/context.ts";

/** How often lists and counts are fetched again while the page is open. */
export const REFRESH_MS = 60_000;
const PAGE_SIZE = 50;

export function useSettings() {
  const { api } = useApp();
  return useQuery({ queryKey: ["settings"], queryFn: () => api.settings() });
}

/** The time zone every date is shown in. UTC until the settings have arrived. */
export function useTimeZone(): string {
  return useSettings().data?.timeZone ?? "UTC";
}

export function useCategories() {
  const { api } = useApp();
  return useQuery({ queryKey: ["categories"], queryFn: () => api.categories() });
}

/** How often the feeds are fetched again while some wait for a fetch of all: its end shows within this time. */
export const FETCH_ALL_REFRESH_MS = 3_000;

/** Whether the feed still waits for its turn in a fetch of all. */
export const awaitsFetch = (feed: Pick<Feed, "fetchRequestedAt">): boolean => feed.fetchRequestedAt !== null;

/**
 * The subscribed feeds. Fetched again like the counts: a fetch on the server changes their state and titles.
 * While some wait for a fetch of all they are fetched again every few seconds, which is how its end is noticed.
 */
export function useFeeds() {
  const { api } = useApp();
  return useQuery({
    queryKey: ["feeds"],
    queryFn: () => api.feeds(),
    refetchInterval: (query) => (query.state.data?.some(awaitsFetch) ? FETCH_ALL_REFRESH_MS : REFRESH_MS),
  });
}

/** The filters with what each hides now. Asked for again whenever a filter, a feed or a category changes. */
export function useFilters() {
  const { api } = useApp();
  return useQuery({ queryKey: ["filters"], queryFn: () => api.filters() });
}

/**
 * How many filters have the given feed or category as their scope, enabled or not: what goes with it when it
 * is deleted. Undefined until the filters have arrived.
 */
export function useScopedFilterCount(target: { feedId: number } | { categoryId: number } | null): number | undefined {
  const filters = useFilters().data;
  if (!filters || target === null) return undefined;
  return filters.filter((filter) =>
    "feedId" in target
      ? filter.scope.type === "feed" && filter.scope.feedId === target.feedId
      : filter.scope.type === "category" && filter.scope.categoryId === target.categoryId,
  ).length;
}

export function useRules() {
  const { api } = useApp();
  return useQuery({ queryKey: ["rules"], queryFn: () => api.rules() });
}

/**
 * How many rules have the given feed or category as their scope, enabled or not: what goes with it when it is
 * deleted. Undefined until the rules have arrived.
 */
export function useScopedRuleCount(target: { feedId: number } | { categoryId: number }): number | undefined {
  const rules = useRules().data;
  if (!rules) return undefined;
  return rules.filter((rule) =>
    "feedId" in target ? rule.scope.type === "feed" && rule.scope.feedId === target.feedId : rule.scope.type === "category" && rule.scope.categoryId === target.categoryId,
  ).length;
}

/**
 * The term groups in their order. Changing them on the settings page sets this anew, so lists and articles
 * take the new colours without a reload.
 */
export function useTermGroups() {
  const { api } = useApp();
  return useQuery({ queryKey: ["term-groups"], queryFn: () => api.termGroups() });
}

/** The saved searches in their order. Their unread counts come with the counts. */
export function useSavedSearches() {
  const { api } = useApp();
  return useQuery({ queryKey: ["saved-searches"], queryFn: () => api.savedSearches() });
}

/** Finds the terms of the term groups in a text. Has no terms until the groups have arrived. */
export function useTermMatcher(): TermMatcher {
  const groups = useTermGroups().data;
  return useMemo(() => createTermMatcher(groups ?? []), [groups]);
}

/**
 * The list views of the entries: the order each lists its articles in. Fetched when the page loads and not
 * again by itself, so that a change on another device does not reorder the list being read.
 */
export function useListViews() {
  const { api } = useApp();
  return useQuery({ queryKey: ["list-views"], queryFn: () => api.listViews(), staleTime: Number.POSITIVE_INFINITY });
}

/**
 * Changes the order or the format of an entry. The screen takes it at once, keeping the setting the change
 * leaves out, and goes back to the view it had when the server cannot store it; `onFailed` then says so.
 */
export function useListViewChange(onFailed: () => void) {
  const { api } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ key, patch }: { key: string; patch: ListViewUpdate }) => api.updateListView(key, patch),
    onMutate: ({ key, patch }) => {
      const before = client.getQueryData<ListViews>(["list-views"]);
      const defaultSort = before?.defaultSort ?? "newest";
      client.setQueryData<ListViews>(["list-views"], { items: withViewChange(before?.items ?? [], key, patch, defaultSort), defaultSort });
      return { before };
    },
    onError: (_error, _variables, context) => {
      client.setQueryData<ListViews>(["list-views"], context?.before ?? { items: [], defaultSort: "newest" });
      onFailed();
    },
  });
}

export function useCounts() {
  const { api } = useApp();
  return useQuery({ queryKey: ["counts"], queryFn: () => api.counts(), refetchInterval: REFRESH_MS });
}

/** How many articles a page of the expanded list holds: each is shown in full. */
export const EXPANDED_PAGE_SIZE = 10;

/**
 * The articles of a list, a page at a time: 50 to a page, or `pageSize`. A list of pages of another size is kept
 * apart, as its pages end elsewhere.
 */
export function useArticleList(filter: ArticleListQuery, enabled = true, pageSize = PAGE_SIZE) {
  const { api } = useApp();
  return useInfiniteQuery({
    queryKey: pageSize === PAGE_SIZE ? ["articles", filter] : ["articles", filter, { pageSize }],
    queryFn: ({ pageParam }) => api.articles({ ...filter, limit: pageSize, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: REFRESH_MS,
    enabled,
  });
}

/**
 * Search results, a page at a time. Kept under "articles", so that a change of an article's flags reaches
 * them as it reaches the lists. Not fetched again by itself: results do not move while the reader goes through them.
 */
export function useArticleSearch(query: Omit<ArticleSearchQuery, "limit" | "cursor">, enabled = true) {
  const { api } = useApp();
  return useInfiniteQuery({
    queryKey: ["articles", "search", query],
    queryFn: ({ pageParam }) => api.search({ ...query, limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

/**
 * The articles of a name found in articles, a page at a time. Kept under "articles", as search results are, and,
 * like them, not fetched again by itself.
 */
export function useMentionArticles(name: string, enabled = true) {
  const { api } = useApp();
  return useInfiniteQuery({
    queryKey: ["articles", "mention", name],
    queryFn: ({ pageParam }) => api.mentionArticles({ name, limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

export function useArticle(id: number | null) {
  const { api } = useApp();
  return useQuery({
    queryKey: ["article", id],
    queryFn: () => api.article(id!),
    enabled: id !== null,
    retry: false,
    // An article is fetched once, except while its summary is being made: then it is asked for again until the wait is over.
    refetchInterval: (query) => (query.state.data?.autoSummaryPending ? REFRESH_MS : false),
  });
}

/** Hears every change `patchArticle` makes to an article, as a list row has it. */
export type ArticlePatchListener = (id: number, patch: Partial<ArticleSummary>) => void;
const patchListeners = new WeakMap<QueryClient, Set<ArticlePatchListener>>();

/**
 * Changes an article in every list and in its own entry, and tells those listening: the rows a list keeps outside
 * the cache. A miss and stopped follow-ups are only on the article: the lists do not show them.
 */
function patchArticle(
  client: QueryClient,
  id: number,
  { missed, followUpsStopped, ...patch }: Partial<ArticleSummary> & Partial<Pick<Article, "missed" | "followUpsStopped">>,
): void {
  client.setQueriesData<InfiniteData<ArticleList>>({ queryKey: ["articles"] }, (data) =>
    data
      ? { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) })) }
      : data,
  );
  client.setQueryData<Article>(["article", id], (article) =>
    article
      ? {
          ...article,
          ...patch,
          ...(missed !== undefined ? { missed } : {}),
          ...(followUpsStopped !== undefined ? { followUpsStopped } : {}),
        }
      : article,
  );
  if (Object.keys(patch).length === 0) return;
  for (const listener of patchListeners.get(client) ?? []) listener(id, patch);
}

/**
 * Hears every change made to a cached article: a translated title, an open time, a read state or a star, and
 * such a change undone when the server could not store it. For the rows a list keeps outside the cache.
 */
export function useArticlePatchListener(listener: ArticlePatchListener): void {
  const client = useQueryClient();
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => {
    let listeners = patchListeners.get(client);
    if (!listeners) patchListeners.set(client, (listeners = new Set()));
    const heard: ArticlePatchListener = (id, patch) => latest.current(id, patch);
    listeners.add(heard);
    return () => void listeners.delete(heard);
  }, [client]);
}

/**
 * The translation of a feed article's content. It is asked for when an article of a feed that translates is
 * opened without one; the server makes and stores it, so this happens once for an article. What arrives is
 * put into the article and into the lists, which show the translated title. While `wait` is set, as it is while
 * the full content is on its way, nothing is asked: what the feed delivered would be translated for nothing.
 */
export function useArticleTranslation(article: Article | undefined, { wait = false }: { wait?: boolean } = {}) {
  const { api } = useApp();
  const client = useQueryClient();
  const id = article?.id ?? null;
  const wanted = !wait && article !== undefined && article.translatable && (article.translation === null || article.translatedTitle === null);
  return useQuery({
    // The full content, once it arrives, is translated anew: the server dropped the translation of the excerpt.
    queryKey: ["article-translation", id, article?.fullContent?.fetchedAt ?? null],
    queryFn: async () => {
      const translation = await api.translateArticle(id!);
      patchArticle(client, id!, { translatedTitle: translation.translatedTitle });
      client.setQueryData<Article>(["article", id], (current) => (current ? { ...current, translation, sourceLanguage: translation.sourceLanguage } : current));
      return translation;
    },
    enabled: wanted,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/**
 * Fetching the full content of feed articles from their pages. `fetch` asks the server and waits for the page;
 * a second press for an article under way does nothing. What arrives, full content or the reason it failed, is
 * put into the article, which is then fetched again. `requestFailed` is for a request that got no answer.
 */
export function useFullContentFetch() {
  const { api } = useApp();
  const client = useQueryClient();
  const underWay = useRef(new Set<number>());
  const [fetching, setFetching] = useState<ReadonlySet<number>>(new Set());
  const [unanswered, setUnanswered] = useState<ReadonlySet<number>>(new Set());
  const fetch = useCallback(
    (id: number) => {
      if (underWay.current.has(id)) return;
      underWay.current.add(id);
      setFetching(new Set(underWay.current));
      setUnanswered((current) => new Set([...current].filter((other) => other !== id)));
      api
        .fetchFullContent(id)
        .then((result) => {
          client.setQueryData<Article>(["article", id], (current) => {
            if (!current) return current;
            if (result.status === "failed") return { ...current, fullContentStatus: "failed", fullContentError: result.error };
            // Storing the full content dropped the translation of what the feed delivered.
            const translation = current.fullContentStatus === "fetched" ? current.translation : null;
            return { ...current, fullContent: result.fullContent, fullContentStatus: "fetched", fullContentError: null, translation };
          });
          void client.invalidateQueries({ queryKey: ["article", id] });
        })
        .catch(() => setUnanswered((current) => new Set([...current, id])))
        .finally(() => {
          underWay.current.delete(id);
          setFetching(new Set(underWay.current));
        });
    },
    [api, client],
  );
  return { fetch, isFetching: (id: number) => fetching.has(id), requestFailed: (id: number) => unanswered.has(id) };
}

/** How much the translation API was used this month. */
export function useTranslationStatus() {
  const { api } = useApp();
  return useQuery({ queryKey: ["translation-status"], queryFn: () => api.translation() });
}

/** How the webhook of the server stands: whether it has one, and what became of what rules sent. */
export function useWebhookStatus() {
  const { api } = useApp();
  return useQuery({ queryKey: ["webhook-status"], queryFn: () => api.webhook() });
}

/** How often an open article is fetched again while its summary is on its way, and for how long. */
const SUMMARY_POLL_MS = 5_000;
const SUMMARY_POLL_TRIES = 36;

/**
 * Asks for the summary of an open article that waits for one, then looks for it every few seconds: the
 * server writes it right away, ahead of the articles nobody has open. `state` says what to tell the reader.
 */
export function useSummaryRequest(article: Article | undefined): "none" | "waiting" | "limit" | "late" {
  const { api } = useApp();
  const client = useQueryClient();
  const id = article?.id ?? null;
  const wanted = article !== undefined && article.autoSummary === null && article.autoSummaryPending;
  const request = useQuery({
    queryKey: ["article-summary-request", id],
    queryFn: () => api.requestSummary(id!),
    enabled: wanted,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const queued = wanted && request.data?.status === "queued";
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!queued) return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > SUMMARY_POLL_TRIES) {
        clearInterval(timer);
        setLate(true);
        return;
      }
      void client.invalidateQueries({ queryKey: ["article", id] });
    }, SUMMARY_POLL_MS);
    return () => clearInterval(timer);
  }, [queued, id, client]);
  if (!wanted) return "none";
  if (request.data?.status === "limit") return "limit";
  if (request.data?.status === "none") return "none";
  return late ? "late" : "waiting";
}

/**
 * Shows articles read or unread in every list and in their detail, before or without a request: the rows the
 * list was scrolled past, and those rows again when the request failed.
 */
export function useReadPatch(): (ids: readonly number[], isRead: boolean) => void {
  const client = useQueryClient();
  return useCallback(
    (ids, isRead) => {
      for (const id of ids) patchArticle(client, id, { isRead });
    },
    [client],
  );
}

/**
 * Records that an article's body is shown, for an article without an open time. The time that comes back goes
 * into every cached copy, so the same article is not sent again. A failure is not shown: the next opening sends
 * it again.
 */
export function useRecordOpened() {
  const { api } = useApp();
  const client = useQueryClient();
  const sending = useRef(new Set<number>());
  return useCallback(
    (article: Pick<Article, "id" | "openedAt">) => {
      if (article.openedAt !== null || sending.current.has(article.id)) return;
      sending.current.add(article.id);
      api.openArticle(article.id).then(
        ({ openedAt }) => patchArticle(client, article.id, { openedAt }),
        () => sending.current.delete(article.id),
      );
    },
    [api, client],
  );
}

/**
 * How long after the last change of flags the counts are fetched again. Until then the screen shows the counts
 * it worked out itself, so that reading one article after another asks the server for them once.
 */
export const COUNTS_SETTLE_MS = 3000;

/** What the counts go by, of an article as the cache has it. */
type CountedArticle = Pick<ArticleSummary, "categoryId" | "feedId" | "origin" | "kind" | "event" | "isRead" | "starred">;

/** An article as some cached list or its own entry has it, or undefined when none holds it. */
function cachedArticle(client: QueryClient, id: number): CountedArticle | undefined {
  const own = client.getQueryData<Article>(["article", id]);
  if (own) return own;
  for (const [, data] of client.getQueriesData<InfiniteData<ArticleList>>({ queryKey: ["articles"] })) {
    for (const page of data?.pages ?? []) {
      const found = page.items.find((item) => item.id === id);
      if (found) return found;
    }
  }
  return undefined;
}

/** By how much a change of flags moves the unread and the starred counts of the article. */
interface CountsDelta {
  article: CountedArticle;
  unread: number;
  starred: number;
}

/**
 * What a change does to the counts, going by the article before it: nothing for a flag it already has, and no
 * unread for an event that has ended, which the server leaves out too. A saved search is not worked out here:
 * only the server knows what it finds. Neither is a duplicate another feed delivered first. The fetch that
 * follows puts both right.
 */
function countsDelta(article: CountedArticle, change: ArticleFlagChange, now: number): CountsDelta {
  const ended = article.kind === "event" && article.event !== null && Date.parse(article.event.endsAt) < now;
  const unread = change.isRead === undefined || change.isRead === article.isRead || ended ? 0 : change.isRead ? -1 : 1;
  const starred = change.starred === undefined || change.starred === article.starred ? 0 : change.starred ? 1 : -1;
  return { article, unread, starred };
}

/** Moves the cached counts by a delta, or back by it with `sign` -1. No count goes below zero. */
function moveCounts(client: QueryClient, { article, unread, starred }: CountsDelta, sign: 1 | -1 = 1): void {
  if (unread === 0 && starred === 0) return;
  const by = (count: number, delta: number) => Math.max(0, count + sign * delta);
  const generated = article.origin === "generated";
  // Going by the feeds as last fetched: whether the article's feed is one that delivers little.
  const feed = generated ? undefined : client.getQueryData<Feed[]>(["feeds"])?.find((entry) => entry.id === article.feedId);
  const infrequent = feed !== undefined && isInfrequentFeed(feed);
  client.setQueryData<Counts>(["counts"], (counts) =>
    counts
      ? {
          ...counts,
          unread: by(counts.unread, unread),
          starred: by(counts.starred, starred),
          generatedUnread: generated ? by(counts.generatedUnread, unread) : counts.generatedUnread,
          uncategorizedUnread: !generated && article.categoryId === null ? by(counts.uncategorizedUnread, unread) : counts.uncategorizedUnread,
          infrequentUnread: infrequent ? by(counts.infrequentUnread, unread) : counts.infrequentUnread,
          categories: counts.categories.map((entry) =>
            entry.categoryId === article.categoryId
              ? { ...entry, unread: by(entry.unread, unread), generatedUnread: generated ? by(entry.generatedUnread, unread) : entry.generatedUnread }
              : entry,
          ),
          feeds: counts.feeds.map((entry) => (entry.feedId === article.feedId ? { ...entry, unread: by(entry.unread, unread) } : entry)),
        }
      : counts,
  );
}

/** A change of an article's read state, star, miss or stopped follow-ups, as sent to the server. */
export interface ArticleFlagChange {
  id: number;
  isRead?: boolean;
  starred?: boolean;
  missed?: boolean;
  followUpsStopped?: boolean;
}

/** A query to fetch again once no change of flags is under way: `exact` for one that was stopped. */
interface StaleQuery {
  queryKey: QueryKey;
  exact: boolean;
}

/** What the changes of flags under way share. */
interface FlagSending {
  /** Changes sent or waiting for their turn, and not yet answered. */
  pending: number;
  /** For each article, answered once the last change of it that was made is answered. */
  lines: Map<number, Promise<void>>;
  /** For each change waiting to be sent, what it waits for: the answer to the change of its article before it. */
  turns: Map<ArticleFlagChange, Promise<void>>;
  /** What to fetch again once every change is answered, by the hash of its key. */
  stale: Map<string, StaleQuery>;
  /** Runs out `COUNTS_SETTLE_MS` after the last change was answered; then the counts are fetched again. */
  countsTimer?: ReturnType<typeof setTimeout>;
}

/**
 * Sets the read state or the star of an article. The screen changes at once, in every list and in the article.
 * When the server cannot store it, the change is undone everywhere it was made, also for an article whose own
 * entry is not cached, and `onFailed` gets what was sent, to say so and to send it again.
 *
 * A fetch of a list or of the article under way when the change is made is stopped, so that an answer read
 * before the change cannot show the old flags again; the queries stopped are fetched again once every change is
 * answered, together with those the changes made stale. Changes of one article are sent one after another, each
 * once the one before is answered, so that the server stores the last one made. Changes of other articles do not
 * wait for them.
 *
 * The counts change at once too, worked out from the article, and are fetched again only once no change has
 * been made for `COUNTS_SETTLE_MS`: a fetch per change would hold up the next article on a server with many.
 */
export function useArticleFlags(onFailed: (change: ArticleFlagChange) => void) {
  const { api } = useApp();
  const client = useQueryClient();
  const sending = useRef<FlagSending>({ pending: 0, lines: new Map(), turns: new Map(), stale: new Map() });
  const markStale = (queryKey: QueryKey, exact = false) => {
    const { stale } = sending.current;
    const hash = hashKey(queryKey);
    // A key to fetch again with what is under it stays so when it is stopped as well.
    if (stale.get(hash)?.exact === false) return;
    stale.set(hash, { queryKey, exact });
  };
  return useMutation({
    mutationFn: async (change: ArticleFlagChange) => {
      // `onMutate` keys the turn by the very object this gets.
      await sending.current.turns.get(change);
      const { id, ...patch } = change;
      return api.updateArticle(id, patch);
    },
    onMutate: async (change) => {
      const state = sending.current;
      state.pending += 1;
      // The turn is taken before anything is awaited, so that the changes of an article keep the order they were made in.
      const before = state.lines.get(change.id) ?? Promise.resolve();
      let answered: () => void = () => {};
      const line = new Promise<void>((resolve) => (answered = resolve));
      state.lines.set(change.id, line);
      state.turns.set(change, before);
      const { id, ...patch } = change;
      const outcome = { failed: false };
      const fetching = client
        .getQueryCache()
        .findAll({ fetchStatus: "fetching", predicate: ({ queryKey: [kind, key] }) => kind === "articles" || (kind === "article" && key === id) });
      // A first load and a load of the next page are not stopped. Stopped, a list of unread articles would come
      // without the article just read in it, and the key that went past the last row would go back to the first
      // row of the last page. The change is put into what they bring instead.
      const loading = (query: (typeof fetching)[number]) => query.state.data === undefined || query.state.fetchMeta?.fetchMore !== undefined;
      for (const query of fetching.filter(loading)) {
        void query.promise?.then(
          () => {
            if (!outcome.failed) patchArticle(client, id, patch);
          },
          () => {},
        );
      }
      const stopped = fetching.filter((query) => !loading(query));
      for (const query of stopped) markStale(query.queryKey, true);
      clearTimeout(state.countsTimer);
      // Counts on their way were read before the change: they would put the old numbers back.
      await Promise.all([
        ...stopped.map((query) => client.cancelQueries({ queryKey: query.queryKey, exact: true })),
        // First counts are let through, as a first list is: the fetch that follows the changes puts them right.
        ...(client.getQueryData(["counts"]) === undefined ? [] : [client.cancelQueries({ queryKey: ["counts"], exact: true })]),
      ]);
      const article = cachedArticle(client, id);
      const counted = article ? countsDelta(article, change, Date.now()) : null;
      patchArticle(client, id, patch);
      if (counted) moveCounts(client, counted);
      return { answered, line, outcome, counted };
    },
    onError: (_error, change, context) => {
      if (context) context.outcome.failed = true;
      if (context?.counted) moveCounts(client, context.counted, -1);
      patchArticle(client, change.id, {
        ...(change.isRead !== undefined ? { isRead: !change.isRead } : {}),
        ...(change.starred !== undefined ? { starred: !change.starred } : {}),
        ...(change.missed !== undefined ? { missed: !change.missed } : {}),
        ...(change.followUpsStopped !== undefined ? { followUpsStopped: !change.followUpsStopped } : {}),
      });
      onFailed(change);
    },
    onSettled: (_data, _error, variables, context) => {
      const state = sending.current;
      state.turns.delete(variables);
      if (context) {
        context.answered();
        if (state.lines.get(variables.id) === context.line) state.lines.delete(variables.id);
      }
      // A miss changes how many misses a topic has had since its interpretation; three make an attention item.
      if (variables.missed !== undefined) {
        markStale(["topics"]);
        markStale(["topic-misses"]);
        markStale(["attention"]);
      }
      // Misses and stars are counted in the stats of the topics and of the sites.
      if (variables.missed !== undefined || variables.starred !== undefined) {
        markStale(["topic-stats"]);
        markStale(["site-stats"]);
      }
      // A star changes which articles the starred list holds.
      if (variables.starred !== undefined) markStale(["articles"]);
      // A read state changes which articles the recently read list holds. While that list is shown, it keeps
      // the row it changed until the reader refreshes; it shows the new list once the reader comes back to it.
      else if (variables.isRead !== undefined) markStale(["articles", { recentlyRead: "true" }]);
      state.pending -= 1;
      // A fetch for one change could read the server before a later change is stored, and show the old flags again.
      if (state.pending > 0) return;
      clearTimeout(state.countsTimer);
      state.countsTimer = setTimeout(() => {
        // A change made since then starts the wait again once it is answered.
        if (state.pending === 0) void client.invalidateQueries({ queryKey: ["counts"] });
      }, COUNTS_SETTLE_MS);
      const stale = [...state.stale.values()];
      state.stale.clear();
      const whole = stale.filter((query) => !query.exact);
      for (const query of stale) {
        // A query under a key fetched again as a whole is not fetched a second time.
        if (query.exact && whole.some((other) => partialMatchKey(query.queryKey, other.queryKey))) continue;
        void client.invalidateQueries({ queryKey: query.queryKey, exact: query.exact });
      }
    },
  });
}

export function useTopics(categoryId: number | null) {
  const { api } = useApp();
  return useQuery({ queryKey: ["topics", categoryId], queryFn: () => api.topics(categoryId!), enabled: categoryId !== null });
}

/** What each topic of the category brought in the last 30 days. Stale once a topic of it is added, changed or removed. */
export function useTopicStats(categoryId: number) {
  const { api } = useApp();
  return useQuery({ queryKey: ["topic-stats", categoryId], queryFn: () => api.topicStats(categoryId) });
}

/** What the sites of the category's candidates brought in the last 30 days, and the sites blocked in it. */
export function useSiteStats(categoryId: number) {
  const { api } = useApp();
  return useQuery({ queryKey: ["site-stats", categoryId], queryFn: () => api.siteStats(categoryId) });
}

/** The versions of a topic, newest first. Stale once the topic is saved or goes back to a version. */
/** The misses of a topic that its next interpretation reads. Asked for only while they are shown. */
export function useTopicMisses(topicId: number, enabled: boolean) {
  const { api } = useApp();
  return useQuery({ queryKey: ["topic-misses", topicId], queryFn: () => api.topicMisses(topicId), enabled });
}

export function useTopicVersions(topicId: number) {
  const { api } = useApp();
  return useQuery({ queryKey: ["topic-versions", topicId], queryFn: () => api.topicVersions(topicId) });
}

/** The minimum importance and limit of articles of a category each time they changed. Stale once the category is saved. */
export function useCategoryVersions(categoryId: number) {
  const { api } = useApp();
  return useQuery({ queryKey: ["category-versions", categoryId], queryFn: () => api.categoryVersions(categoryId) });
}

export function useProviders() {
  const { api } = useApp();
  return useQuery({ queryKey: ["providers"], queryFn: () => api.providers(), refetchInterval: REFRESH_MS });
}

/** The model calls of the budget period, split by category and by day. Fetched as often as the providers. */
export function useUsage() {
  const { api } = useApp();
  return useQuery({ queryKey: ["usage"], queryFn: () => api.usage(), refetchInterval: REFRESH_MS });
}

/** How many runs the run history asks for, newest first. The list has no way to load older ones. */
export const RUNS_LIMIT = 100;

/** Runs are fetched every few seconds while one is waiting or in progress, and every minute otherwise. */
export function useRuns(category?: number) {
  const { api } = useApp();
  return useQuery({
    queryKey: ["runs", category ?? null],
    queryFn: () => api.runs({ category, limit: RUNS_LIMIT }),
    refetchInterval: (query) =>
      query.state.data?.some((run) => run.status === "queued" || run.status === "running") ? 3000 : REFRESH_MS,
  });
}

/** What the runs went through that the user should look at. Fetched again like the counts. */
export function useAttention() {
  const { api } = useApp();
  return useQuery({ queryKey: ["attention"], queryFn: () => api.attention(), refetchInterval: REFRESH_MS });
}

/**
 * Dismisses an attention item. The item leaves the screen at once, and comes back when the server cannot store
 * the dismissal; `onFailed` then says so.
 */
export function useDismissAttention(onFailed: () => void) {
  const { api } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => api.dismissAttention(key),
    onMutate: async (key) => {
      await client.cancelQueries({ queryKey: ["attention"] });
      const before = client.getQueryData<AttentionList>(["attention"]);
      if (before) {
        const items = before.items.filter((item) => item.key !== key);
        client.setQueryData<AttentionList>(["attention"], { items, count: items.length });
      }
      return { before };
    },
    onError: (_error, _key, context) => {
      if (context?.before) client.setQueryData<AttentionList>(["attention"], context.before);
      onFailed();
    },
  });
}

/**
 * Puts a topic's web search by the model, cut to once a day, back to every run. On success the topic and the
 * attention items are read again, so the item and the note in the topic's editor go away; `onFailed` says it failed.
 */
export function useRestoreLlmSearch(onFailed: () => void) {
  const { api } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (topicId: number) => api.restoreLlmSearch(topicId),
    onSuccess: async (topic) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["attention"] }),
        client.invalidateQueries({ queryKey: ["topics", topic.categoryId] }),
      ]);
    },
    onError: () => onFailed(),
  });
}

export function useRun(id: number | null) {
  const { api } = useApp();
  return useQuery({
    queryKey: ["run", id],
    queryFn: () => api.run(id!),
    enabled: id !== null,
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === "queued" || query.state.data?.status === "running" ? 3000 : false),
  });
}

/** How often the digests are fetched again while one is being made. */
export const DIGEST_BUILDING_MS = 5000;

/** The digests, the latest first. Fetched every few seconds while one is being made, and every minute otherwise. */
export function useDigests() {
  const { api } = useApp();
  return useQuery({
    queryKey: ["digests"],
    queryFn: () => api.digests({ limit: 200 }),
    refetchInterval: (query) => (query.state.data?.building ? DIGEST_BUILDING_MS : REFRESH_MS),
  });
}

/**
 * The latest digest of a period, or null when there is none yet: what the list of unread articles shows above
 * its rows, and what the mark beside the entry of digests is about. A digest made of a list is never it.
 */
export function useLatestDigest() {
  const { api } = useApp();
  return useQuery({
    queryKey: ["digests", "latest"],
    queryFn: async () => (await api.digests({ limit: 1, kind: "period" })).items[0] ?? null,
    refetchInterval: REFRESH_MS,
  });
}

/**
 * Records that a digest is shown in full, for a digest without an open time. The time that comes back goes
 * into the cached copies, so the same digest is not sent again. A failure is not shown: the next showing sends
 * it again.
 */
export function useRecordDigestOpened() {
  const { api } = useApp();
  const client = useQueryClient();
  const sending = useRef(new Set<number>());
  return useCallback(
    (digest: Pick<Digest, "id" | "openedAt">) => {
      if (digest.openedAt !== null || sending.current.has(digest.id)) return;
      sending.current.add(digest.id);
      api.openDigest(digest.id).then(
        ({ openedAt }) => {
          client.setQueryData<Digest>(["digest", digest.id], (cached) => (cached ? { ...cached, openedAt } : cached));
          client.setQueryData<DigestSummary | null>(["digests", "latest"], (cached) => (cached?.id === digest.id ? { ...cached, openedAt } : cached));
          client.setQueryData<DigestList>(["digests"], (cached) =>
            cached ? { ...cached, items: cached.items.map((item) => (item.id === digest.id ? { ...item, openedAt } : item)) } : cached,
          );
        },
        () => sending.current.delete(digest.id),
      );
    },
    [api, client],
  );
}

/** One digest with its sections and the source articles that are still stored. */
export function useDigest(id: number | null) {
  const { api } = useApp();
  return useQuery({ queryKey: ["digest", id], queryFn: () => api.digest(id!), enabled: id !== null });
}

/** The annotations of every article, the last made first, a page at a time. */
export function useAnnotationList() {
  const { api } = useApp();
  return useInfiniteQuery({
    queryKey: ["annotations"],
    queryFn: ({ pageParam }) => api.annotations({ limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

type AnnotationPages = InfiniteData<AnnotationList>;

/**
 * Writing annotations. What the server answers goes into the article and into the list of annotations at once,
 * without fetching them again. An annotation also decides whether filters hide a feed article and what search
 * finds, so the lists, the counts, the filters and search results are marked stale; search results are read
 * again when they are opened.
 */
export function useAnnotationActions() {
  const { api } = useApp();
  const client = useQueryClient();

  const stale = () => {
    for (const key of ["counts", "filters", "feeds"]) void client.invalidateQueries({ queryKey: [key] });
    // A list on screen takes in or lets go of the article now; search results only when they are opened again.
    void client.invalidateQueries({ queryKey: ["articles"], predicate: (query) => query.queryKey[1] !== "search" });
    void client.invalidateQueries({ queryKey: ["articles", "search"], refetchType: "none" });
  };
  const patchArticle = (articleId: number, change: (annotations: Article["annotations"]) => Article["annotations"]) =>
    client.setQueryData<Article>(["article", articleId], (article) => (article ? { ...article, annotations: change(article.annotations) } : article));
  const patchList = (change: (items: AnnotationList["items"]) => AnnotationList["items"]) =>
    client.setQueryData<AnnotationPages>(["annotations"], (data) =>
      data ? { ...data, pages: data.pages.map((page) => ({ ...page, items: change(page.items) })) } : data,
    );
  /** The row of the list for an annotation of an article, with the titles of the article as the cache has it. */
  const rowOf = (articleId: number, annotation: { id: number; createdAt: string; quote: string | null; note: string | null }, kind: "highlight" | "note") => {
    const article = client.getQueryData<Article>(["article", articleId]);
    return article
      ? {
          kind,
          id: annotation.id,
          articleId,
          origin: article.origin,
          title: article.title,
          translatedTitle: article.translatedTitle,
          quote: annotation.quote,
          note: annotation.note,
          createdAt: annotation.createdAt,
        }
      : null;
  };
  const prepend = (row: AnnotationList["items"][number] | null) => {
    if (!row) return void client.invalidateQueries({ queryKey: ["annotations"] });
    client.setQueryData<AnnotationPages>(["annotations"], (data) =>
      data ? { ...data, pages: data.pages.map((page, index) => (index === 0 ? { ...page, items: [row, ...page.items.filter((item) => item.id !== row.id)] } : page)) } : data,
    );
  };

  return {
    async addHighlight(articleId: number, input: HighlightCreate): Promise<Highlight> {
      const highlight = await api.addHighlight(articleId, input);
      patchArticle(articleId, (annotations) => ({ ...annotations, highlights: [...annotations.highlights, highlight] }));
      prepend(rowOf(articleId, highlight, "highlight"));
      stale();
      return highlight;
    },
    async updateHighlight(highlight: Highlight, note: string | null): Promise<Highlight> {
      const changed = await api.updateHighlight(highlight.id, note);
      patchArticle(highlight.articleId, (annotations) => ({
        ...annotations,
        highlights: annotations.highlights.map((item) => (item.id === changed.id ? changed : item)),
      }));
      patchList((items) => items.map((item) => (item.id === changed.id ? { ...item, note: changed.note } : item)));
      stale();
      return changed;
    },
    async deleteHighlight(highlight: Highlight): Promise<void> {
      await api.deleteHighlight(highlight.id);
      patchArticle(highlight.articleId, (annotations) => ({ ...annotations, highlights: annotations.highlights.filter((item) => item.id !== highlight.id) }));
      patchList((items) => items.filter((item) => item.id !== highlight.id));
      stale();
    },
    async saveNote(articleId: number, text: string): Promise<ArticleNote> {
      const before = client.getQueryData<Article>(["article", articleId])?.annotations.note ?? null;
      const note = await api.saveArticleNote(articleId, text);
      patchArticle(articleId, (annotations) => ({ ...annotations, note }));
      const list = client.getQueryData<AnnotationPages>(["annotations"]);
      const listed = list?.pages.some((page) => page.items.some((item) => item.id === note.id));
      if (listed) patchList((items) => items.map((item) => (item.id === note.id ? { ...item, note: note.text } : item)));
      else if (before?.id === note.id) {
        // A note written before keeps the place of when it was made, on a page not loaded yet, where the next page
        // brings it with the new text. When no page is left to load, the list is older than the note and is read again.
        if (list && list.pages.at(-1)?.nextCursor == null) void client.invalidateQueries({ queryKey: ["annotations"] });
      } else prepend(rowOf(articleId, { id: note.id, createdAt: note.createdAt, quote: null, note: note.text }, "note"));
      stale();
      return note;
    },
    async deleteNote(articleId: number): Promise<void> {
      const before = client.getQueryData<Article>(["article", articleId])?.annotations.note ?? null;
      await api.deleteArticleNote(articleId);
      patchArticle(articleId, (annotations) => ({ ...annotations, note: null }));
      patchList((items) => items.filter((item) => !(item.kind === "note" && item.articleId === articleId) && item.id !== before?.id));
      stale();
    },
  };
}
