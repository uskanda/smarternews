import { FEED_STATS_DAYS, INFREQUENT_FEED_MAX, MAX_MARK_SEEN } from "@smarternews/core/api";
import type { Article, ArticleListQuery, ArticleSummary, Category, DigestTargetRequest, Feed, ListFormat, ListSort } from "@smarternews/core/api";
import { useQueryClient, type InfiniteData, type Query } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import {
  type ArticleFlagChange,
  useArticle,
  useArticleFlags,
  useArticlePatchListener,
  useRecordOpened,
  useArticleList,
  useArticleSearch,
  useCategories,
  useCounts,
  useFeeds,
  EXPANDED_PAGE_SIZE,
  useFullContentFetch,
  useListViewChange,
  useListViews,
  useMentionArticles,
  useReadPatch,
  useSavedSearches,
  useSettings,
  useTimeZone,
} from "../api/queries.ts";
import { useApp } from "../app/context.ts";
import { articleLink } from "../lib/article-link.ts";
import { copyText } from "../lib/clipboard.ts";
import { unfold } from "../lib/collapsed.ts";
import { focusWithin, followScroll } from "../lib/follow.ts";
import { useHotkeys } from "../lib/keys.ts";
import { useLayout } from "../lib/layout.ts";
import { usePending } from "../lib/pending.ts";
import { useScrollRead } from "../lib/scroll-read.ts";
import {
  ANNOTATIONS_LABEL,
  buildNav,
  checkSearchWords,
  FEEDS_LABEL,
  FORMAT_LABELS,
  FORMAT_OPTIONS,
  GENERATED_LABEL,
  hasImportanceFilter,
  hasListControls,
  hasReadToggle,
  hasSortMenu,
  listFormatOf,
  listKey as keyOf,
  holdArrivals,
  listSortOf,
  mergeKept,
  nextTarget,
  RECENTLY_READ_LABEL,
  SORT_LABELS,
  sortKeyFor,
  sortOptionsOf,
  targetFilter,
  targetScope,
  INFREQUENT_LABEL,
  UNCATEGORIZED_LABEL,
  type ListTarget,
} from "@smarternews/client";
import { setFocusMode, useFocusMode } from "../lib/focus-mode.ts";
import { PANES, usePanes } from "../lib/panes.ts";
import { categorySettingsPath, listPathOf, topicEditPath } from "../lib/paths.ts";
import { lineHeights } from "../styles/sizes.ts";
import { PaneResizer } from "../ui/PaneResizer.tsx";
import { useToast } from "../shell/toast.tsx";
import { Button, Checkbox, ErrorNotice, Loading, messageFor, RefreshIcon } from "../ui/controls.tsx";
import { LoadMore } from "../ui/LoadMore.tsx";
import { AddFeedDialog } from "./AddFeedDialog.tsx";
import { AddTopicButton } from "./AddTopicDialog.tsx";
import { AnnotationList } from "./AnnotationList.tsx";
import { ArticleRow } from "./ArticleRow.tsx";
import { ArticleView, type ArticleNeighbors } from "./ArticleView.tsx";
import { countNewArticles } from "./count-new.ts";
import { CategorySettingsLink, EventList } from "./EventList.tsx";
import { FeedOptionsDialog } from "./FeedOptionsDialog.tsx";
import { FeedStatusBanner } from "./FeedStatusBanner.tsx";
import { LatestDigest } from "./LatestDigest.tsx";
import { ViewMenu, type ViewChoice, type ViewSwitch } from "./ViewMenu.tsx";
import { MarkOlderMenu, type MarkOlderPeriod } from "./MarkOlderMenu.tsx";
import { ExpandedArticle } from "./ExpandedArticle.tsx";
import { SaveSearchButton } from "./SaveSearchDialog.tsx";
import { firstRowBelow, useScrollToRead } from "./scroll-read.ts";
import { SummarizeList } from "./SummarizeList.tsx";

export type View =
  | "unread"
  | "all"
  | "starred"
  | "generated"
  /** The feed articles of every subscribed feed. One feed is `feed`. */
  | "feeds"
  /** The feed articles of the feeds that deliver little. */
  | "infrequent"
  | "uncategorized"
  | "recentlyRead"
  /** The reader's annotations: a list of annotations, not of articles. */
  | "annotations"
  | "category"
  | "category-generated"
  | "feed"
  /** Search results: the words and the narrowing are in the query of the path. */
  | "search"
  /** The results of a saved search: its id is in the path, its words and narrowing on the server. */
  | "savedSearch"
  /** The articles of a name found in articles: the name is in the query of the path. */
  | "mention";

const TITLES: Record<Exclude<View, "category" | "category-generated" | "feed" | "search" | "savedSearch" | "mention">, string> = {
  unread: "未読",
  all: "すべて",
  starred: "スター",
  generated: GENERATED_LABEL,
  feeds: FEEDS_LABEL,
  infrequent: INFREQUENT_LABEL,
  uncategorized: UNCATEGORIZED_LABEL,
  recentlyRead: RECENTLY_READ_LABEL,
  annotations: ANNOTATIONS_LABEL,
};
const EMPTY: ArticleSummary[] = [];

/** Whether a query's last fetch failed, with or without data from before. */
const hasFailed = (query: Query): boolean => query.state.status === "error";
const NO_IDS: ReadonlySet<number> = new Set();
const NO_HELD: number[] = [];

/**
 * What the user has seen of a list newest first: the rows shown, and the time the server read the list then.
 * `ids` is null while it waits for a fetch that ends after `since`, the time of the data it was asked at.
 */
interface ListBase {
  key: string;
  ids: ReadonlySet<number> | null;
  since: number;
  asOf: string | undefined;
}

/**
 * What an empty list says. The importance filter comes first, since it may be why nothing is left; read articles
 * are not suggested once they are shown.
 */
function EmptyList({
  view,
  hasSources,
  includeRead,
  importantOnly,
  onWiden,
}: {
  view: View;
  hasSources: boolean;
  includeRead: boolean;
  importantOnly: boolean;
  onWiden: () => void;
}) {
  const link = "text-primary underline underline-offset-4";
  if (!hasSources) {
    return (
      <div className="flex flex-col items-start gap-sm p-lg type-body-md">
        <p>カテゴリがまだありません。</p>
        <Link to="/settings" className={link}>
          設定でカテゴリを追加する
        </Link>
      </div>
    );
  }
  if (importantOnly) {
    return (
      <div className="flex flex-col items-start gap-sm p-lg type-body-md">
        <p>重要度4以上の記事はありません。</p>
        <Button onClick={onWiden}>絞り込みを外す</Button>
      </div>
    );
  }
  if (view === "recentlyRead") {
    return (
      <div className="flex flex-col items-start gap-sm p-lg type-body-md">
        <p>直近7日に読んだ記事はありません。</p>
        <Link to="/unread" className={link}>
          「未読」を開く
        </Link>
      </div>
    );
  }
  if (view === "infrequent") {
    return (
      <div className="flex flex-col items-start gap-sm p-lg type-body-md">
        <p>
          {includeRead ? "ここに出す記事はありません。" : "ここに出す未読の記事はありません。"}
          直近{FEED_STATS_DAYS}日に保存した記事が{INFREQUENT_FEED_MAX}件以下の購読フィードの記事が、ここに並びます。
        </p>
      </div>
    );
  }
  if (view === "unread") {
    return (
      <div className="flex flex-col items-start gap-sm p-lg type-body-md">
        <p>未読の記事はありません。</p>
        <Link to="/all" className={link}>
          すべての記事を見る
        </Link>
      </div>
    );
  }
  const text =
    view === "starred"
      ? "スターを付けた記事はありません。"
      : view === "all"
        ? "記事はまだありません。カテゴリを実行すると、ここに並びます。"
        : includeRead
          ? "ここに出す記事はありません。"
          : "ここに出す記事はありません。既読も表示すると、読んだ記事を確かめられます。";
  return <p className="p-lg type-body-md text-on-surface-muted">{text}</p>;
}

/** What the list of a name says when no article has the name, or when there is no name to look for. */
function MentionEmpty({ name }: { name: string }) {
  return (
    <p className="p-lg type-body-md text-on-surface-muted">
      {name.length === 0 ? "名前が指定されていません。記事の本文の下の名前を選んでください。" : `「${name}」を含む記事はありません。`}
    </p>
  );
}

/** What the search results say when they are empty: why, and what the reader can do next. */
function SearchEmpty({ words, narrowed, onWiden }: { words: string; narrowed: boolean; onWiden: () => void }) {
  if (words.length === 0) return <p className="p-lg type-body-md text-on-surface-muted">検索欄に語を入れて、Enterキーを押してください。</p>;
  return (
    <div className="flex flex-col items-start gap-sm p-lg type-body-md">
      <p>「{words}」に一致する記事はありません。</p>
      {narrowed ? <Button onClick={onWiden}>絞り込みを外す</Button> : null}
      <p className="text-on-surface-muted">語を減らすと、見つかることがあります。</p>
    </div>
  );
}

const SELECT = "rounded-md border border-outline-strong bg-surface px-sm py-xs type-body-md text-on-surface";

/** The height of the list's visible area, followed as it changes while `active`, and measured again when the element comes. */
function useListHeight(element: HTMLElement | null, active: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!active || !element) return;
    setHeight(element.clientHeight);
    const observer = new ResizeObserver(() => setHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, active]);
  return height;
}

/** The reading screen: a list of articles for the chosen view, and the chosen article beside it. */
export function ReaderPage({ view }: { view: View }) {
  const { api, now } = useApp();
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const layout = useLayout();
  const panes = usePanes(layout);
  const client = useQueryClient();
  const toast = useToast();
  // Marking all as read, by the button or by Shift+A: a second one before the answer would mark nothing, and its
  // toast would take the place of the first one's undo.
  const [markingAll, runMarkAll] = usePending();
  const timeZone = useTimeZone();
  const settings = useSettings();
  // A failed change of flags is answered with what this render holds: the kept rows, the toast, sending again.
  const flagFailed = useRef<(change: ArticleFlagChange) => void>(() => {});
  const flagRetry = useRef<(change: ArticleFlagChange) => void>(() => {});
  const flags = useArticleFlags((change) => flagFailed.current(change));

  const categories = useCategories();
  const feeds = useFeeds();
  const inCategory = view === "category" || view === "category-generated";
  const isSearch = view === "search";
  const isSaved = view === "savedSearch";
  // Both are search results, read with the search of the API: the words of the path, or those of a saved search.
  const searching = isSearch || isSaved;
  const isMention = view === "mention";
  const isAnnotations = view === "annotations";
  const savedSearches = useSavedSearches();
  const category: Category | undefined = inCategory ? categories.data?.find((entry) => entry.slug === params.slug) : undefined;
  const feed: Feed | undefined = view === "feed" ? feeds.data?.find((entry) => String(entry.id) === params.feedId) : undefined;
  const savedSearch = isSaved ? savedSearches.data?.find((entry) => String(entry.id) === params.savedSearchId) : undefined;
  // Null until the category, the feed or the saved search the path names is known.
  const target = useMemo<ListTarget | null>(() => {
    if (inCategory) return category ? { type: "category", categoryId: category.id, generatedOnly: view === "category-generated" } : null;
    if (view === "feed") return feed ? { type: "feed", feedId: feed.id } : null;
    if (view === "savedSearch") return savedSearch ? { type: "savedSearch", savedSearchId: savedSearch.id } : null;
    // Search results and the articles of a name are no list of the left pane.
    if (view === "search" || view === "mention") return null;
    return { type: view };
  }, [view, inCategory, category, feed, savedSearch]);
  // The categories or the feeds the path waits for, when they could not be loaded: the list never comes without them.
  const awaited = inCategory ? categories : view === "feed" ? feeds : null;
  const awaitedFailed = awaited !== null && awaited.isError && awaited.data === undefined ? awaited : null;
  const isEvents = view === "category" && category?.kind === "event";
  const readToggle = target !== null && hasReadToggle(target) && !isEvents;
  // Search results, saved or not, and the articles of a name never offer marking everything read: they are found
  // articles, not a list to finish.
  const listControls = !searching && !isMention && (target === null || hasListControls(target));
  // Feed articles have no importance, so the filter is offered only where generated articles can be.
  // A feed is none of those even before the feeds have arrived and its target is known.
  const importanceFilter = listControls && view !== "feed" && (target === null || hasImportanceFilter(target));
  const articleId = params.articleId && /^\d+$/.test(params.articleId) ? Number(params.articleId) : null;
  // The annotation chosen in the list of annotations, which the article is brought to.
  const annotationParam = isAnnotations ? search.get("annotation") : null;
  const focusAnnotation = annotationParam && /^\d{1,15}$/.test(annotationParam) ? Number(annotationParam) : null;
  const includeRead = search.get("read") === "1";
  // An event category offers no such filter, so a `min=4` left in the address does not narrow marking all as read.
  const importantOnly = importanceFilter && !isEvents && search.get("min") === "4";
  // The order the entry keeps. The list waits for the views, so that it is not fetched first in the wrong order.
  const listViews = useListViews();
  const viewsSettled = listViews.isSuccess || listViews.isError;
  const sortMenu = target !== null && !isSearch && hasSortMenu(target, categories.data);
  const sort: ListSort = target !== null && sortMenu ? listSortOf(target, listViews.data?.items, categories.data, listViews.data?.defaultSort) : "newest";
  const sortChange = useListViewChange(() => toast({ message: "並び順を保存できませんでした。もう一度試してください。" }));
  // The format is kept by the same entries as the order; every other list is in the standard format.
  const format: ListFormat = target !== null && sortMenu ? listFormatOf(target, listViews.data?.items, categories.data) : "standard";
  const compact = format === "compact";
  const expanded = format === "expanded";
  const formatChange = useListViewChange(() => toast({ message: "表示を保存できませんでした。もう一度試してください。" }));

  const filter = useMemo<ArticleListQuery>(() => {
    if (target === null) return {};
    if (isEvents) return { category: category!.id, kind: "event" };
    return {
      ...(importantOnly ? { minImportance: 4 } : {}),
      ...targetFilter(target, sort),
      ...(readToggle && !includeRead ? { unread: "true" as const } : {}),
    };
  }, [target, category, isEvents, readToggle, includeRead, importantOnly, sort]);
  // The search: the words, a category by its slug or a feed by its id, and whether only unread or starred articles count.
  const words = isSearch ? (search.get("q") ?? "").trim() : "";
  const searchSlug = isSearch ? search.get("category") : null;
  const searchCategory = searchSlug ? categories.data?.find((entry) => entry.slug === searchSlug) : undefined;
  const feedParam = isSearch ? search.get("feed") : null;
  const searchFeedId = feedParam && /^\d{1,15}$/.test(feedParam) ? Number(feedParam) : undefined;
  const searchUnread = isSearch && search.get("unread") === "true";
  const searchStarred = isSearch && search.get("starred") === "true";
  const searchQuery = useMemo(
    () =>
      // A saved search: its words and narrowing, unread only until the read ones are asked for.
      savedSearch
        ? {
            q: savedSearch.query,
            ...(savedSearch.categoryId !== null ? { category: savedSearch.categoryId } : {}),
            ...(savedSearch.feedId !== null ? { feed: savedSearch.feedId } : {}),
            ...(includeRead ? {} : { unread: "true" as const }),
          }
        : {
            q: words,
            ...(searchCategory ? { category: searchCategory.id } : {}),
            ...(searchFeedId !== undefined ? { feed: searchFeedId } : {}),
            ...(searchUnread ? { unread: "true" as const } : {}),
            ...(searchStarred ? { starred: "true" as const } : {}),
          },
    [savedSearch, includeRead, words, searchCategory, searchFeedId, searchUnread, searchStarred],
  );
  const narrowed = searchSlug !== null || searchFeedId !== undefined || searchUnread || searchStarred;
  // Words the server refuses, from a URL typed or kept, are not sent: trying again would fail the same way.
  const wordsProblem = isSearch && words.length > 0 ? checkSearchWords(words) : null;
  // A category is named by its slug, so the search waits for the categories when it names one.
  const results = useArticleSearch(
    searchQuery,
    isSaved
      ? savedSearch !== undefined
      : isSearch && words.length > 0 && wordsProblem === null && (searchSlug === null || categories.data !== undefined),
  );
  const terms = searching ? results.data?.pages[0]?.terms : undefined;
  // The articles of a name: every one, read ones included, newest first, whatever the entry chosen before.
  const mentionName = isMention ? (search.get("name") ?? "").trim() : "";
  const mentionList = useMentionArticles(mentionName, isMention && mentionName.length > 0);
  // The lists that can be summed up in a digest: a search with words, the articles of a name, the starred articles.
  // A search that names a category waits for it, as the search itself does.
  const digestTarget: DigestTargetRequest | null =
    view === "starred"
      ? { type: "starred" }
      : isMention && mentionName.length > 0
        ? { type: "mention", name: mentionName }
        : isSearch && words.length > 0 && (searchSlug === null || searchCategory !== undefined)
          ? {
              type: "search",
              q: words,
              ...(searchCategory ? { category: searchCategory.id } : {}),
              ...(searchFeedId !== undefined ? { feed: searchFeedId } : {}),
              ...(searchUnread ? { unread: true as const } : {}),
            }
          : null;

  const unreadOnly = isSearch ? searchUnread : isSaved ? !includeRead : filter.unread === "true";
  // The recently read articles stop being listed once put back to unread: such a row is kept like a read one in an unread list.
  const recentlyRead = filter.recentlyRead === "true";
  const list = useArticleList(
    filter,
    target !== null && viewsSettled && !isAnnotations && !isSaved,
    expanded ? EXPANDED_PAGE_SIZE : undefined,
  );
  const active = searching ? results : isMention ? mentionList : list;
  // No list of articles: the annotations, and a feed or a category not known, or not yet. Their filter is empty,
  // the filter of すべて, whose rows are in the cache: they are no rows of this page, for the keys or the list.
  const noArticles = isAnnotations || (!searching && !isMention && target === null);
  const fetched = useMemo<ArticleSummary[]>(
    () => (noArticles ? undefined : (searching ? results.data : isMention ? mentionList.data : list.data)?.pages.flatMap((page) => page.items)) ?? EMPTY,
    [noArticles, searching, isMention, results.data, mentionList.data, list.data],
  );
  // Rows a refetch brings above the rows shown wait for the user: shown at once, they would push down the row
  // about to be opened. Only a list newest first, fetched again by itself, holds them; an oldest first one adds
  // them at its end, where they move nothing. `base` is what the user has seen of the list, and the time the
  // server read it then. It is taken again once a fetch that is under way, or that the user asked for, is done.
  const holding = !searching && !isMention && !isEvents && !noArticles && sort === "newest";
  const baseKey = `${holding ? "hold" : "free"}|${sort}|${format}|${JSON.stringify(filter)}`;
  const [base, setBase] = useState<ListBase>(() => ({ key: baseKey, ids: null, since: list.isFetching ? list.dataUpdatedAt : -1, asOf: undefined }));
  let currentBase = base;
  if (base.key !== baseKey) {
    currentBase = { key: baseKey, ids: null, since: list.isFetching ? list.dataUpdatedAt : -1, asOf: undefined };
    setBase(currentBase);
  }
  if (holding && currentBase.ids === null && list.data !== undefined && list.dataUpdatedAt > currentBase.since) {
    currentBase = { ...currentBase, ids: new Set(list.data.pages.flatMap((page) => page.items.map((item) => item.id))), asOf: list.data.pages[0]?.asOf };
    setBase(currentBase);
  }
  const baseIds = holding ? currentBase.ids : null;
  // The article being read is never held: an annotation can bring back its row, hidden by a filter until then.
  const { shown: visible, held } = useMemo(
    () => (baseIds === null ? { shown: fetched, held: NO_HELD } : holdArrivals(fetched, baseIds, articleId)),
    [fetched, baseIds, articleId],
  );
  // What the next page brings joins what the user has seen, so that a row a later refetch puts above it is held.
  if (baseIds !== null && visible.some((item) => !baseIds.has(item.id))) {
    setBase({ ...currentBase, ids: new Set([...baseIds, ...visible.map((item) => item.id)]) });
  }
  /** Shows what the next fetch brings as it comes, and takes what the user has seen again from it. */
  function retakeBase() {
    setBase({ key: baseKey, ids: null, since: list.dataUpdatedAt, asOf: undefined });
  }

  const excerpts = useMemo(
    () => new Map(results.data?.pages.flatMap((page) => page.items.map((item) => [item.id, item] as const)) ?? []),
    [results.data],
  );

  // Articles read during this visit stay in an unread list until the user changes the list or refreshes. A
  // change of order is the same list: what was kept moves to its place in the new order.
  // Until the category or the feed the path names is known, the list has a key of its own: what is read in the
  // meantime is kept under it, and carried over once the list turns out to be an unread or recently read one.
  const pendingKey = inCategory || view === "feed" ? `pending:${view}:${params.slug ?? params.feedId ?? ""}` : null;
  const pending = target === null && pendingKey !== null;
  const listKey =
    target === null && pendingKey !== null
      ? pendingKey
      : JSON.stringify(
          isSaved
            ? { saved: params.savedSearchId, ...searchQuery }
            : isSearch
              ? searchQuery
              : isMention
                ? { mention: mentionName }
                : isAnnotations
                  ? { annotations: true }
                  : { ...filter, order: undefined },
        );
  const [kept, setKept] = useState<{ key: string; items: ArticleSummary[] }>({ key: listKey, items: [] });
  if (kept.key !== listKey) {
    const settled = !pending && kept.key === pendingKey && (unreadOnly || recentlyRead);
    setKept({ key: listKey, items: settled ? kept.items : [] });
  }
  const sortKey = target ? sortKeyFor(target, sort) : undefined;
  // The article open now, as the server last gave it. A row of it may be made from it before the list arrives.
  const opened = useArticle(articleId).data;
  // What is kept joins the list once it has arrived, so that a row read before then does not stand alone meanwhile.
  // A kept row shows what arrived since it was kept, such as a translated title, with the flags it was kept with.
  // What arrived updated after the row was kept is a follow-up, made unread again on the server: it shows as it
  // arrived.
  const arrived = active.data !== undefined;
  const items = useMemo(() => {
    if (noArticles) return EMPTY;
    if (!arrived) return visible;
    const fresh = new Map(fetched.map((item) => [item.id, item]));
    if (opened) fresh.set(opened.id, opened);
    const rows = (kept.key === listKey ? kept.items : []).map((item) => {
      const latest = fresh.get(item.id);
      if (!latest) return item;
      if (latest.updatedAt > item.updatedAt) return latest;
      return { ...latest, isRead: item.isRead, starred: item.starred, starredAt: item.starredAt, readAt: item.readAt };
    });
    return mergeKept(visible, rows, sortKey, sort);
  }, [noArticles, arrived, fetched, visible, opened, kept, listKey, sortKey, sort]);
  // The kept rows are outside the cache: what changes an article there, a translated title or a change of flags
  // undone after a failure, is put on them here.
  useArticlePatchListener((id, patch) =>
    setKept((current) =>
      current.items.some((item) => item.id === id)
        ? { key: current.key, items: current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) }
        : current,
    ),
  );

  // Rows scrolled past the top are marked read, where the user chose so, in the lists that are to be finished:
  // not in the recently read articles, which is where a mistake is put right, nor in search results, saved or
  // not, the articles of a name, or events. None of these but events and saved searches has a target.
  const [refreshes, setRefreshes] = useState(0);
  const listScroll = useRef<HTMLDivElement | null>(null);
  // The same element as a value: the annotations have none, so what listens to it starts again when it comes.
  const [listScrollElement, setListScrollElement] = useState<HTMLDivElement | null>(null);
  const setListScroll = useCallback((element: HTMLDivElement | null) => {
    listScroll.current = element;
    setListScrollElement(element);
  }, []);
  const listRows = useRef<HTMLUListElement>(null);
  const root = useRef<HTMLDivElement>(null);

  // On a narrow screen the list goes away while an article is open. Where each list was scrolled to, and the
  // article last opened from it, are kept here, so that going back, by the link or by the browser, finds both.
  const positions = useRef(new Map<string, number>());
  const [lastOpened, setLastOpened] = useState<{ key: string; id: number } | null>(null);
  if (articleId !== null && (lastOpened === null || lastOpened.key !== listKey || lastOpened.id !== articleId)) setLastOpened({ key: listKey, id: articleId });
  /** The article chosen in the list: the one open, or else the one last opened from this list. */
  const current = articleId ?? (lastOpened?.key === listKey ? lastOpened.id : null);
  // The expanded list has no article pane: an article opened by its path, from a link, takes the screen alone, as
  // on a narrow screen, with the way back to the list.
  // Focus mode is offered where the list and the article are side by side, while an article is open: it shows the
  // article alone, as a narrow screen does. It ends when the article is closed, and with this screen.
  const focusOffered = layout !== "narrow" && !expanded && articleId !== null;
  const focusMode = useFocusMode() && focusOffered;
  useEffect(() => {
    if (!focusOffered) setFocusMode(false);
  }, [focusOffered]);
  useEffect(() => () => setFocusMode(false), []);
  const alone = layout === "narrow" || expanded || focusMode;
  const listShown = !alone || articleId === null;
  const listWasShown = useRef(listShown);
  // Back in the list: where it was left, with the article last read in view and the focus on it. This comes
  // before the marking of what is scrolled past, so that the marking starts from the place put back and does
  // not take the scroll that puts it back for the reader's own.
  useLayoutEffect(() => {
    const wasShown = listWasShown.current;
    listWasShown.current = listShown;
    if (wasShown || !listShown) return;
    const pane = root.current?.querySelector<HTMLElement>("[data-list-scroll]");
    if (!pane) return;
    const saved = positions.current.get(listKey);
    if (saved !== undefined) pane.scrollTop = saved;
    const link = pane.querySelector<HTMLElement>('[aria-current="true"]');
    const row = link?.closest("li");
    if (!link || !row) return;
    const view = pane.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const height = pane.clientHeight || view.height;
    const rowTop = box.top - view.top + pane.scrollTop;
    const rowBottom = rowTop + box.height;
    // Only as far as it takes: a row below comes in at the bottom edge, a row above at the top edge.
    const to = followScroll({ top: pane.scrollTop, height, rowTop, rowBottom, step: rowBottom > pane.scrollTop + height ? -1 : 1 });
    if (to !== null) pane.scrollTop = to;
    link.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the list comes back, not when it changes
  }, [listShown]);

  const readPatch = useReadPatch();
  const scrollReadChosen = useScrollRead();
  // The annotations are no list of articles: nothing there is marked read by scrolling.
  const scrollReadOn = scrollReadChosen && target !== null && !searching && !recentlyRead && !isEvents && !isAnnotations && listShown;
  /** Shows rows of the list read or unread without a request of its own: an unread list keeps the rows. */
  const showManyRead = (ids: readonly number[], isRead: boolean) => {
    const changed = new Set(ids);
    setKept((current) => {
      if (current.key !== listKey) return current;
      // Copied from the rows shown now, for a row kept already too: the copy kept before may have an old title.
      const shown = new Map(items.filter((item) => changed.has(item.id)).map((item) => [item.id, item]));
      const known = new Set(current.items.map((item) => item.id));
      const added = unreadOnly ? [...shown.values()].filter((item) => !known.has(item.id)) : [];
      return {
        key: listKey,
        items: [...current.items, ...added].map((item) => (changed.has(item.id) ? { ...(shown.get(item.id) ?? item), isRead } : item)),
      };
    });
    readPatch(ids, isRead);
  };
  const scrollRead = useScrollToRead({
    enabled: scrollReadOn,
    scrollRef: listScroll,
    scrollElement: listScrollElement,
    rowsRef: listRows,
    items,
    resetKey: `${listKey}#${refreshes}`,
    show: showManyRead,
    onFailed: (retry) =>
      toast({ message: "スクロールした記事を既読にできませんでした", durationMs: 10_000, action: { label: "もう一度試す", run: retry } }),
  });
  const listHeight = useListHeight(listScrollElement, scrollReadOn);

  const basePath = isMention
    ? "/mentions"
    : isSaved
      ? `/s/${params.savedSearchId ?? ""}`
      : ((target && listPathOf(target, () => category?.slug)) ?? `/${view}`);
  const query = search.toString() ? `?${search.toString()}` : "";
  const articlePath = (id: number) => `${basePath}/${id}${query}`;
  const listPath = `${basePath}${query}`;
  const categoryName = (categoryId: number | null) => categories.data?.find((entry) => entry.id === categoryId)?.name ?? "";
  const feedName = (feedId: number | null) => feeds.data?.find((entry) => entry.id === feedId)?.title ?? "";
  /**
   * Where the feed's name in the article leads: the unread list of that feed, as the left pane opens it. A wide
   * screen keeps the article open beside it; a narrow one shows the list alone. None in the list of that feed.
   */
  const feedListPath = (article: Article): string | null => {
    const feedId = article.feedId;
    if (feedId === null || !feeds.data?.some((entry) => entry.id === feedId)) return null;
    if (view === "feed" && feed?.id === feedId) return null;
    const path = listPathOf({ type: "feed", feedId }, () => undefined)!;
    return layout === "narrow" ? path : `${path}/${article.id}`;
  };
  /** What a row shows beside the time: the feed of a feed article, the category of a generated one. */
  const sourceName = (item: ArticleSummary) => (item.origin === "feed" ? feedName(item.feedId) : categoryName(item.categoryId));
  // The list of one feed, or of the generated articles of one category: every row has the name the list has.
  const oneSource = view === "feed" || view === "category-generated";

  /**
   * Shows a change of the read state in the list: an unread or recently read list keeps the row. An article opened
   * before the list arrived, or from beyond the pages loaded, is not in the list: its row is made from the article.
   */
  function showRead(id: number, isRead: boolean) {
    // Put back to unread by the user: scrolling past it does not read it again until the list is read anew.
    if (!isRead) scrollRead.exclude(id);
    const summary = items.find((item) => item.id === id) ?? (opened?.id === id ? opened : undefined);
    if ((unreadOnly || recentlyRead || pending) && summary) {
      setKept((current) => ({
        key: listKey,
        items: [...current.items.filter((item) => item.id !== id), { ...summary, isRead }],
      }));
    }
  }
  function setRead(id: number, isRead: boolean) {
    showRead(id, isRead);
    flags.mutate({ id, isRead });
  }
  /**
   * Marks a generated article as a miss, which reads it too, and offers to undo both; pressed again, takes only the
   * mark away. The read state is sent only when it changes, so that a failure puts back no more than was changed.
   * The toast leads on to the editor of the article's topic, where its misses can be read into the criteria: the
   * first topic of an article made for several, whose misses stand beside each of them on that page.
   */
  function toggleMiss(target: Pick<Article, "id" | "isRead" | "missed" | "categoryId" | "topics">) {
    if (target.missed) return void flags.mutate({ id: target.id, missed: false });
    const wasRead = target.isRead;
    if (!wasRead) showRead(target.id, true);
    flags.mutate({ id: target.id, missed: true, ...(wasRead ? {} : { isRead: true }) });
    const topic = target.topics[0];
    const review = target.categoryId !== null && topic ? topicEditPath(target.categoryId, topic.id) : null;
    toast({
      message: wasRead ? "外れの印を付けました" : "外れの印を付けて、既読にしました",
      durationMs: 10_000,
      action: { label: "取り消す", run: () => undoMiss(target.id, wasRead) },
      ...(review ? { more: { label: "トピックを見直す", run: () => void navigate(review) } } : {}),
    });
  }
  /** Takes the mark away, and puts the article back to unread when it was unread before the mark. */
  function undoMiss(id: number, wasRead: boolean) {
    if (!wasRead) showRead(id, false);
    flags.mutate({ id, missed: false, ...(wasRead ? {} : { isRead: false }) });
  }
  /** Copies the headline and the main source of the article as a Markdown link, and says whether it was copied. */
  async function copyLink(target: Pick<Article, "title" | "translatedTitle" | "primaryUrl">) {
    const link = articleLink(target);
    if (link === null) return;
    toast({ message: (await copyText(link)) ? "リンクをコピーしました" : "リンクをコピーできませんでした" });
  }
  /** Changes the star: a row unstarred in the starred list is kept there, like a read one in an unread list. */
  function setStar(id: number, starred: boolean) {
    const summary = items.find((item) => item.id === id);
    setKept((current) =>
      !starred && target?.type === "starred" && summary
        ? { key: listKey, items: [...current.items.filter((item) => item.id !== id), { ...summary, starred }] }
        : { key: current.key, items: current.items.map((item) => (item.id === id ? { ...item, starred } : item)) },
    );
    flags.mutate({ id, starred });
  }
  function toggleStar(target: { id: number; starred: boolean }) {
    setStar(target.id, !target.starred);
  }
  /** Sends a change of flags again, as the screen of now has it: a retry after a failure. */
  function sendFlags(change: ArticleFlagChange) {
    const { id, isRead, starred, missed, followUpsStopped } = change;
    if (followUpsStopped !== undefined) return void flags.mutate(change);
    if (missed !== undefined) {
      if (isRead !== undefined) showRead(id, isRead);
      return void flags.mutate(change);
    }
    if (isRead !== undefined) setRead(id, isRead);
    if (starred !== undefined) setStar(id, starred);
  }
  flagFailed.current = (change) => {
    // The kept rows are put back with the cache, by the listener above.
    const { isRead, starred, missed, followUpsStopped } = change;
    const message =
      followUpsStopped !== undefined
        ? followUpsStopped
          ? "続報を止められませんでした"
          : "続報の停止を解除できませんでした"
        : missed !== undefined
        ? missed
          ? "外れの印を付けられませんでした"
          : "外れの印を外せませんでした"
        : isRead !== undefined
          ? isRead
            ? "既読にできませんでした"
            : "未読に戻せませんでした"
          : starred
            ? "スターを付けられませんでした"
            : "スターを外せませんでした";
    toast({ message, durationMs: 10_000, action: { label: "もう一度試す", run: () => flagRetry.current(change) } });
  };
  flagRetry.current = sendFlags;

  // Full content: the fetch is kept here, for the `w` key and the article pane alike. Which content is shown is
  // held for one visit to an article; choosing it again shows the full content.
  const fullContent = useFullContentFetch();
  // A set, as the expanded list shows many articles at once; it is held while that list is.
  const [deliveredShown, setDeliveredShown] = useState<ReadonlySet<number>>(() => new Set());
  useEffect(() => setDeliveredShown(new Set()), [articleId]);

  // Opening an unread article marks it as read, once per visit to that article. An article that waits for its
  // full content has it asked for: once read, it would no longer be fetched by itself. Its body is shown now, so
  // the server records the opening; marking read anywhere else does not.
  const recordOpened = useRecordOpened();
  const autoMarked = useRef<number | null>(null);
  useEffect(() => {
    if (!opened || autoMarked.current === opened.id) return;
    autoMarked.current = opened.id;
    recordOpened(opened);
    if (opened.fullContentStatus === "waiting") fullContent.fetch(opened.id);
    if (!opened.isRead) setRead(opened.id, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when another article is opened, not on every change
  }, [opened?.id]);
  useEffect(() => {
    if (articleId === null) autoMarked.current = null;
  }, [articleId]);

  function toggleDelivered(id: number) {
    setDeliveredShown((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  /** What the article pane and every article of the expanded list are given, whichever article they show. */
  const articleViewProps = (id: number) => ({
    id,
    categoryName,
    feedName,
    feedListPath,
    timeZone,
    articlePath,
    onToggleStar: toggleStar,
    onToggleRead: (article: Article) => setRead(article.id, !article.isRead),
    onToggleMiss: toggleMiss,
    onToggleFollowUps: (article: Article) => flags.mutate({ id: article.id, followUpsStopped: !article.followUpsStopped }),
    onCopyLink: (article: Article) => void copyLink(article),
    fullContent: {
      fetching: fullContent.isFetching(id),
      requestFailed: fullContent.requestFailed(id),
      showDelivered: deliveredShown.has(id),
      onFetch: () => fullContent.fetch(id),
      onToggle: () => toggleDelivered(id),
    },
    terms,
  });

  function refresh() {
    setKept({ key: listKey, items: [] });
    retakeBase();
    setRefreshes((count) => count + 1);
    return Promise.all([
      client.invalidateQueries({ queryKey: ["articles"] }),
      client.invalidateQueries({ queryKey: ["counts"] }),
      // The list of annotations is not a list of articles, so it is fetched again on its own.
      isAnnotations ? client.invalidateQueries({ queryKey: ["annotations"] }) : undefined,
      // The categories and the feeds only when they failed: the left pane and the list of one wait for them.
      client.invalidateQueries({ queryKey: ["categories"], predicate: hasFailed }),
      client.invalidateQueries({ queryKey: ["feeds"], predicate: hasFailed }),
    ]);
  }

  // A refresh the user asked for, by the button or r: it shows that it is under way, and says what came of it.
  const [refreshing, setRefreshing] = useState(false);
  async function refreshByUser() {
    if (refreshing) return;
    setRefreshing(true);
    const listQueryKey = isSearch ? ["articles", "search", searchQuery] : isMention ? ["articles", "mention", mentionName] : ["articles", filter];
    const before = [...visible, ...(kept.key === listKey ? kept.items : [])].map((item) => item.id);
    const complete = !active.hasNextPage;
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
    // A failure is shown above the list already.
    const state = client.getQueryState<InfiniteData<{ items: ArticleSummary[] }>>(listQueryKey);
    if (!state || state.status !== "success" || state.fetchStatus !== "idle" || state.error) return;
    const after = state.data?.pages.flatMap((page) => page.items.map((item) => item.id)) ?? [];
    const count = countNewArticles({ before, after, complete });
    toast({ message: count > 0 ? `新しい記事が${count}件あります` : "新しい記事はありませんでした" });
  }

  /**
   * Opens the next list below this one that still has unread articles, by counts fetched after the marking.
   * Returns the name of the list it opened, or null when there is none.
   */
  async function openNext(from: ListTarget): Promise<string | null> {
    const counts = await client.fetchQuery({ queryKey: ["counts"], queryFn: () => api.counts(), staleTime: 0 });
    const model = buildNav({ categories: categories.data ?? [], feeds: feeds.data ?? [], counts });
    const next = nextTarget(model, from);
    const path = next ? listPathOf(next, (id) => categories.data?.find((entry) => entry.id === id)?.slug) : null;
    if (!next || !path) return null;
    // The entry may sit below a folded category.
    const group = next.type === "feed" ? feeds.data?.find((feed) => feed.id === next.feedId)?.categoryId : next.type === "category" ? next.categoryId : undefined;
    if (next.type === "feed" || (next.type === "category" && next.generatedOnly)) {
      unfold(group == null ? keyOf({ type: "uncategorized" }) : keyOf({ type: "category", categoryId: group, generatedOnly: false }));
    }
    void navigate(path);
    // The button that was pressed is gone with the old list: the keyboard continues in the new one.
    document.getElementById("content")?.focus();
    const entry = model.groups.flatMap((candidate) => [candidate.entry, ...candidate.children]).find((candidate) => keyOf(candidate.target) === keyOf(next));
    const parent = next.type === "category" && next.generatedOnly ? categories.data?.find((category) => category.id === next.categoryId)?.name : undefined;
    return entry ? (parent ? `${parent}の${entry.label}` : entry.label) : null;
  }
  // The end of the list offers the same move, while the counts at hand name a list to move to. Pressed with
  // counts grown old, it opens nothing, and the counts fetched for it take the offer away.
  const counts = useCounts().data;
  const hasNext = useMemo(
    () => target !== null && nextTarget(buildNav({ categories: categories.data ?? [], feeds: feeds.data ?? [], counts }), target) !== null,
    [target, categories.data, feeds.data, counts],
  );
  const openNextFromEnd =
    target !== null && hasNext
      ? () => void openNext(target).catch(() => toast({ message: "次の項目を開けませんでした。もう一度試してください。" }))
      : null;

  /**
   * Puts back to unread what marking all as read marked. The rows kept in the list that is open now stay: the
   * list may be another one by now, read since the marking. A failure says so and offers to send it all again.
   */
  async function undoMarkAll(ids: number[]) {
    try {
      await api.markUnread(ids);
    } catch {
      toast({ message: "既読を取り消せませんでした", durationMs: 10_000, action: { label: "もう一度試す", run: () => void undoMarkAll(ids) } });
      return;
    }
    // What comes back was asked for: it joins the list without waiting for the user.
    retakeBase();
    void client.invalidateQueries({ queryKey: ["articles"] });
    void client.invalidateQueries({ queryKey: ["counts"] });
  }

  /**
   * What the list does once the digest above it marked the articles of its period read, or put them back: it is
   * read again, as after marking all as read and after undoing that.
   */
  function afterDigestRead(what: "marked" | "undone") {
    if (what === "marked") return void refresh();
    retakeBase();
    void client.invalidateQueries({ queryKey: ["articles"] });
    void client.invalidateQueries({ queryKey: ["counts"] });
  }

  function markAllRead() {
    return markRead((asOf) => asOf, true, "");
  }
  /**
   * Marks read what is older than the period. It stays on this list, whatever the setting: what is left unread is
   * what the reader is about to read.
   */
  function markOlderRead(period: MarkOlderPeriod) {
    return markRead(
      (asOf) => {
        const cutoff = new Date(now().getTime() - period.ms).toISOString();
        return cutoff < asOf ? cutoff : asOf;
      },
      false,
      `${period.label}より古い未読はありません`,
    );
  }
  /**
   * Marks read the unread articles of the list updated before the time `before` gives for the time the list was
   * read, and offers to undo it. `none` is what is said when nothing was marked; empty, the count is said.
   */
  async function markRead(before: (asOf: string) => string, advance: boolean, none: string) {
    if (!listControls) return;
    // When the server read the list: what arrived later stays unread, and what is on pages not loaded yet is
    // marked too, whatever the order. A refetch reads the first page again, and moves the time with it, unless
    // it brought rows that are held: those the user has not seen stay unread.
    const asOf = held.length > 0 && currentBase.asOf !== undefined ? currentBase.asOf : list.data?.pages[0]?.asOf;
    if (asOf === undefined || visible.length === 0) return;
    try {
      const result = await api.markRead({ before: before(asOf), ...(target ? targetScope(target) : {}), ...(importantOnly ? { minImportance: 4 } : {}) });
      void refresh();
      // Nothing to undo, and nothing finished to move on from.
      if (result.updated === 0 && none.length > 0) return void toast({ message: none });
      // Moving on is an extra: when it fails, the marking has still happened and can still be undone.
      const opened = advance && target && settings.data?.advanceAfterMarkAll ? await openNext(target).catch(() => null) : null;
      toast({
        message: opened ? `${result.updated}件を既読にしました。「${opened}」を開きました` : `${result.updated}件を既読にしました`,
        durationMs: 10_000,
        action: { label: "取り消す", run: () => void undoMarkAll(result.ids) },
      });
    } catch (error) {
      toast({ message: error instanceof Error ? "既読にできませんでした。もう一度試してください。" : "既読にできませんでした。" });
    }
  }

  /**
   * Marks read the unread rows shown above the article chosen, in whatever order the list is in, and offers to undo
   * it. The article chosen and the rows below it stay as they are, and so do rows held back or not loaded: only what
   * the reader has passed is marked. Each row is sent with the version shown, so a follow-up since stays unread.
   */
  async function markAboveRead(chosenId: number) {
    const at = items.findIndex((item) => item.id === chosenId);
    if (at < 0) return;
    const above = items.slice(0, at).filter((item) => !item.isRead);
    if (above.length === 0) return void toast({ message: "選んだ記事より上に未読はありません" });
    const shownIds = above.map((item) => item.id);
    showManyRead(shownIds, true);
    const marked: number[] = [];
    try {
      for (let start = 0; start < above.length; start += MAX_MARK_SEEN) {
        const part = above.slice(start, start + MAX_MARK_SEEN).map(({ id, updatedAt }) => ({ id, updatedAt }));
        marked.push(...(await api.markSeenRead(part)).ids);
      }
    } catch {
      // What an earlier request marked is put back with the rest, so that the list says what the server holds.
      if (marked.length > 0) await api.markUnread(marked).catch(() => undefined);
      showManyRead(shownIds, false);
      void client.invalidateQueries({ queryKey: ["counts"] });
      return void toast({ message: "既読にできませんでした。もう一度試してください。" });
    }
    void client.invalidateQueries({ queryKey: ["counts"] });
    void client.invalidateQueries({ queryKey: ["articles", { recentlyRead: "true" }] });
    toast({
      message: `${marked.length}件を既読にしました`,
      durationMs: 10_000,
      action: { label: "取り消す", run: () => void undoMarkAbove(marked, shownIds) },
    });
  }
  /** Puts back to unread what marking the rows above marked, and shows those rows unread again where they are. */
  async function undoMarkAbove(ids: number[], shownIds: number[]) {
    try {
      if (ids.length > 0) await api.markUnread(ids);
    } catch {
      toast({ message: "既読を取り消せませんでした", durationMs: 10_000, action: { label: "もう一度試す", run: () => void undoMarkAbove(ids, shownIds) } });
      return;
    }
    showManyRead(shownIds, false);
    for (const id of shownIds) scrollRead.exclude(id);
    void client.invalidateQueries({ queryKey: ["counts"] });
    void client.invalidateQueries({ queryKey: ["articles", { recentlyRead: "true" }] });
  }

  function toggleParam(name: "read" | "min" | "unread" | "starred", value: string, on: boolean) {
    const next = new URLSearchParams(search);
    if (on) next.set(name, value);
    else next.delete(name);
    setSearch(next, { replace: true });
  }

  /** Narrows the search to a category (`c:<slug>`), a feed (`f:<id>`), or nothing (an empty value). */
  function setNarrowing(value: string) {
    const next = new URLSearchParams(search);
    next.delete("category");
    next.delete("feed");
    if (value.startsWith("c:")) next.set("category", value.slice(2));
    if (value.startsWith("f:")) next.set("feed", value.slice(2));
    setSearch(next, { replace: true });
  }
  function widen() {
    const next = new URLSearchParams(search);
    for (const name of ["category", "feed", "unread", "starred"]) next.delete(name);
    setSearch(next, { replace: true });
  }
  const narrowingId = useId();

  /** Lists the entry in the other order, from its start; the article open stays open. */
  function changeSort(next: ListSort) {
    if (target === null) return;
    sortChange.mutate({ key: keyOf(target), patch: { sort: next } });
  }
  /** Shows the entry in another format; the order and the article open stay. */
  function changeFormat(next: ListFormat) {
    if (target === null) return;
    formatChange.mutate({ key: keyOf(target), patch: { format: next } });
  }
  // A list in another order, and another list, start at the top: every list is drawn by this one page, which
  // would keep the place the last list was scrolled to. Going up reads nothing by scrolling.
  useLayoutEffect(() => {
    if (listScroll.current) listScroll.current.scrollTop = 0;
  }, [sort, listKey, format]);
  const narrowing = searchSlug !== null ? `c:${searchSlug}` : searchFeedId !== undefined ? `f:${searchFeedId}` : "";

  const index = current === null ? -1 : items.findIndex((item) => item.id === current);
  // A move with a key takes the list along; a click leaves it where the reader put it.
  const keyStep = useRef(0);
  // The focus goes along with a move with a key when it was in the list, so it stays on the row chosen.
  const keyFocus = useRef(false);
  const scrollingList = () => root.current?.querySelector<HTMLElement>("[data-list-scroll]");
  const loadingMore = useRef(false);
  const go = (id: number, step: number) => {
    keyStep.current = step;
    keyFocus.current = focusWithin(scrollingList());
    // Only the first article opened adds to the history; a run of keys after it would make back slow to leave.
    void navigate(articlePath(id), { replace: articleId !== null });
  };
  // The list and the article on screen now, read after an await to see whether the reader has gone elsewhere.
  const place = useRef({ listKey, articleId });
  place.current = { listKey, articleId };
  /**
   * Past the last article loaded, the next page is loaded first, and its first article opened. A page that did
   * not load leaves the article open and says so; a reader who went elsewhere meanwhile is left there.
   */
  const moveOn = async (then: (id: number) => void = (id) => go(id, 1)) => {
    if (loadingMore.current) return;
    loadingMore.current = true;
    const from = { listKey, articleId };
    const loaded = active.data?.pages.length ?? 0;
    try {
      let failed = false;
      let first: { id: number } | undefined;
      try {
        const result = await active.fetchNextPage();
        const pages: ReadonlyArray<{ items: ReadonlyArray<{ id: number }> }> = result.data?.pages ?? [];
        failed = result.isError;
        if (pages.length > loaded) first = pages[loaded]?.items[0];
      } catch {
        failed = true;
      }
      if (place.current.listKey !== from.listKey || place.current.articleId !== from.articleId) return;
      if (first) then(first.id);
      else if (failed) toast({ message: "続きを読み込めませんでした。もう一度試してください。" });
    } finally {
      loadingMore.current = false;
    }
  };
  // Past the last article of all, the choice stays, and the reader is shown and told that the list ends here.
  // Each press counts, so that a screen reader says it again.
  const [endSaid, setEndSaid] = useState(0);
  useEffect(() => setEndSaid(0), [articleId, listKey]);
  const reachEnd = () => {
    setEndSaid((count) => count + 1);
    // On a narrow screen the body hides the list, and the end of the body says the same.
    const pane = listShown ? scrollingList() : articlePane.current;
    const end = pane?.querySelector<HTMLElement>("[data-list-end]");
    if (!pane || !end) return;
    const view = pane.getBoundingClientRect();
    const box = end.getBoundingClientRect();
    const top = box.top - view.top + pane.scrollTop;
    const to = followScroll({ top: pane.scrollTop, height: pane.clientHeight || view.height, rowTop: top, rowBottom: top + box.height, step: -1 });
    if (to !== null) pane.scrollTop = to;
  };
  const move = (step: number) => {
    if (loadingMore.current) return;
    if (step > 0 && index !== -1 && index + step >= items.length) {
      if (active.hasNextPage) return void moveOn();
      return reachEnd();
    }
    const target = items[index === -1 ? (step > 0 ? 0 : items.length - 1) : index + step];
    if (!target) return;
    go(target.id, step);
  };
  useLayoutEffect(() => {
    const step = keyStep.current;
    const focus = keyFocus.current;
    keyStep.current = 0;
    keyFocus.current = false;
    const pane = scrollingList();
    const link = pane?.querySelector<HTMLElement>('[aria-current="true"]');
    const row = link?.closest("li");
    if (step === 0 || !pane || !link || !row) return;
    if (focus) link.focus({ preventScroll: true });
    const view = pane.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const rowTop = box.top - view.top + pane.scrollTop;
    const to = followScroll({ top: pane.scrollTop, height: pane.clientHeight || view.height, rowTop, rowBottom: rowTop + box.height, step });
    if (to !== null) pane.scrollTop = to;
  }, [articleId]);
  // The article pane starts every article at its top.
  const articlePane = useRef<HTMLDivElement>(null);
  /** The move through the list of annotations, which that list puts here while it is shown. */
  const annotationMove = useRef<((step: 1 | -1) => void) | null>(null);
  useLayoutEffect(() => {
    if (articlePane.current) articlePane.current.scrollTop = 0;
  }, [articleId]);
  /**
   * Space: the body down by a screen less a line, so the last line read stays in view, or on to the next
   * article at its end. Shift+Space the other way. Without a body, the article j or k would choose. On the
   * list of annotations, the annotation j or k would choose there.
   */
  /** Scrolls a pane by a screen less a line, so the last line read stays in view. */
  const scrollByScreen = (pane: HTMLElement, step: 1 | -1) => {
    // The line height is in pixels at the browser's default 16px; the text grows with the font size it is set to.
    const rootSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const line = lineHeights["body-lg"] * (rootSize > 0 ? rootSize / 16 : 1);
    const by = Math.max(pane.clientHeight - line, line);
    pane.scrollTop = Math.max(0, pane.scrollTop + step * by);
  };
  const page = (step: 1 | -1) => {
    // The expanded list is read by scrolling it: its end loads the next page by itself.
    if (expandedList) return void (listScroll.current && scrollByScreen(listScroll.current, step));
    const pane = articlePane.current;
    const onward = () => (isAnnotations ? annotationMove.current?.(step) : move(step));
    if (articleId === null || !pane) return onward();
    const end = step === 1 ? pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1 : pane.scrollTop <= 0;
    if (end) return onward();
    scrollByScreen(pane, step);
  };

  // The expanded list: every article in full, one after another, in place of the article pane. An article is
  // fetched, and what an open article asks for is asked, once it first comes into view. The keys work on the
  // article at the top of the view, which the mark at the right edge shows.
  const expandedList = expanded && listShown;
  const [seen, setSeen] = useState<{ key: string; ids: ReadonlySet<number> }>(() => ({ key: listKey, ids: new Set() }));
  const seenIds = seen.key === listKey ? seen.ids : NO_IDS;
  const markSeen = (id: number) =>
    setSeen((current) => {
      const ids = current.key === listKey ? current.ids : NO_IDS;
      return ids.has(id) ? current : { key: listKey, ids: new Set([...ids, id]) };
    });
  const [topId, setTopId] = useState<number | null>(null);
  /** The article at the top of the view: the first one not wholly scrolled past. */
  const findTop = () => {
    const pane = listScroll.current;
    const rows = listRows.current;
    if (!expandedList || !pane || !rows) return;
    setTopId(items[firstRowBelow(pane, rows.children)]?.id ?? null);
  };
  useLayoutEffect(findTop, [expandedList, items, listKey]);
  const topItem = expandedList ? (items.find((item) => item.id === topId) ?? items[0]) : undefined;
  // The article itself, for the keys that need more than its row; fetched already, as it is in view.
  const topArticle = useArticle(topItem && seenIds.has(topItem.id) ? topItem.id : null).data;
  const expandedRow = (id: number) => listScroll.current?.querySelector<HTMLElement>(`[data-expanded-article][data-article-id="${id}"]`) ?? null;
  /** Brings the headline of an article to the top of the view, and reads the article, as opening it would. */
  const bringToTop = (id: number) => {
    const pane = listScroll.current;
    const row = expandedRow(id);
    if (!pane || !row) return;
    pane.scrollTop = Math.max(0, row.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop);
    setTopId(id);
    markSeen(id);
    const item = items.find((entry) => entry.id === id);
    if (item && !item.isRead) setRead(id, true);
  };
  // The first article of a page loaded by `j` past the last one, brought to the top once it is drawn.
  const broughtNext = useRef<number | null>(null);
  useLayoutEffect(() => {
    const id = broughtNext.current;
    if (id === null || !expandedRow(id)) return;
    broughtNext.current = null;
    bringToTop(id);
  });
  /**
   * `j` and `k`: the headline of the next or the previous article to the top. `k` on an article whose headline is
   * scrolled past goes back to that headline first. Past the last article loaded, the next page is loaded first.
   */
  const expandedMove = (step: 1 | -1) => {
    if (loadingMore.current) return;
    const pane = listScroll.current;
    const at = topItem ? items.indexOf(topItem) : -1;
    if (step < 0 && topItem && pane) {
      const row = expandedRow(topItem.id);
      if (row && row.getBoundingClientRect().top < pane.getBoundingClientRect().top - 1) return bringToTop(topItem.id);
    }
    const next = at + step;
    if (next < 0) return;
    if (next >= items.length) {
      if (active.hasNextPage) return void moveOn((id) => (broughtNext.current = id));
      return reachEnd();
    }
    bringToTop(items[next]!.id);
  };
  /** An article that came into view and has arrived: what opening it records and asks for. */
  const shown = (article: Article) => {
    recordOpened(article);
    if (article.fullContentStatus === "waiting") fullContent.fetch(article.id);
  };

  const selected: Pick<Article, "id" | "isRead" | "starred" | "primaryUrl"> | undefined = expandedList ? topItem : (opened ?? items[index]);
  // The article the keys of its body work on: the one in the article pane, or the one at the top of the expanded list.
  const focused: Article | undefined = expandedList ? topArticle : opened && opened.id === articleId ? opened : undefined;
  // A page not loaded yet may hold unread articles, which marking all as read takes too. An event category has no
  // switch for the read events, but its unread ones are still a list to finish.
  const canMarkAll =
    listControls && (view === "unread" || readToggle || isEvents) && (visible.some((item) => !item.isRead) || Boolean(active.hasNextPage));
  // The rows above the article chosen can be marked read where marking all as read is offered, once a row is chosen.
  const aboveChosen = canMarkAll && !isEvents && selected && items.some((item) => item.id === selected.id) ? selected.id : null;
  useHotkeys(
    {
      // The list of annotations moves through its own rows.
      j: isAnnotations ? undefined : () => (expandedList ? expandedMove(1) : move(1)),
      k: isAnnotations ? undefined : () => (expandedList ? expandedMove(-1) : move(-1)),
      Space: () => page(1),
      "Shift+Space": () => page(-1),
      // The same as the buttons and the toggle beside the list, and only while they are offered.
      // The same as the button under the body, and only while it is shown.
      f: focusOffered ? () => setFocusMode(!focusMode) : undefined,
      "Shift+A": canMarkAll ? () => void runMarkAll(markAllRead) : undefined,
      // The same as the entry of the menu beside that button, and only while it is offered.
      "Shift+M": aboveChosen !== null ? () => void runMarkAll(() => markAboveRead(aboveChosen)) : undefined,
      // The list of annotations is read again without a word: it has a button of its own for that.
      r: isAnnotations ? () => void refresh() : () => void refreshByUser(),
      u: readToggle ? () => toggleParam("read", "1", !includeRead) : undefined,
      s: selected ? () => toggleStar(selected) : undefined,
      m: selected ? () => setRead(selected.id, !selected.isRead) : undefined,
      // The same as the button under the body of a generated article, and only while it is shown.
      x: focused?.origin === "generated" ? () => toggleMiss(focused) : undefined,
      o: selected?.primaryUrl ? () => void window.open(selected.primaryUrl!, "_blank", "noopener,noreferrer") : undefined,
      // The same as the button under the body, and only while it is shown.
      c: focused && articleLink(focused) !== null ? () => void copyLink(focused) : undefined,
      // Fetches the full content of a feed article without one, or switches between it and what the feed delivered.
      w:
        focused?.origin === "feed" && !fullContent.isFetching(focused.id)
          ? () => (focused.fullContent !== null ? toggleDelivered(focused.id) : fullContent.fetch(focused.id))
          : undefined,
    },
    { now },
  );

  if (inCategory && categories.data && !category) {
    return <p className="p-xl type-body-md">このカテゴリはありません。</p>;
  }
  if (view === "feed" && feeds.data && !feed) {
    return <p className="p-xl type-body-md">この購読フィードはありません。</p>;
  }
  if (isSaved && savedSearches.data && !savedSearch) {
    return <p className="p-xl type-body-md">この保存した検索はありません。</p>;
  }

  const showList = listShown;
  const showArticle = !alone || articleId !== null;
  // On a narrow screen the list is out of sight: the end of the body leads to the articles beside this one.
  const headline = (item: ArticleSummary) => item.translatedTitle ?? item.title;
  const previousItem = items[index - 1];
  const nextItem = items[index + 1];
  const neighbors: ArticleNeighbors | null =
    (layout === "narrow" || focusMode) && articleId !== null && index !== -1
      ? {
          previous: previousItem ? { title: headline(previousItem), to: articlePath(previousItem.id) } : null,
          next: nextItem ? { title: headline(nextItem), to: articlePath(nextItem.id) } : null,
          more: !nextItem && active.hasNextPage ? () => move(1) : null,
          end: !nextItem && !active.hasNextPage ? { openNext: openNextFromEnd } : null,
        }
      : null;
  const title =
    view === "category"
      ? (category?.name ?? "")
      : view === "category-generated"
        ? category
          ? `${category.name}の${GENERATED_LABEL}`
          : ""
        : view === "feed"
          ? (feed?.title ?? "")
          : view === "search"
            ? words.length > 0
              ? `「${words}」の検索結果`
              : "検索"
            : view === "savedSearch"
              ? (savedSearch?.name ?? "")
              : view === "mention"
                ? mentionName.length > 0
                  ? `「${mentionName}」を含む記事`
                  : "名前を含む記事"
                : TITLES[view];
  // One time for every row, to the minute: the rows are memoized, and a new time on each render would draw them
  // all again. A row shows the time of day, 昨日, or a date, none of which changes within the minute.
  const listMinute = Math.floor(now().getTime() / 60_000) * 60_000;

  // The order, the format and the switches of the list are in one menu, so that the header is one row.
  const viewChoices: ViewChoice<string>[] =
    sortMenu && target !== null
      ? [
          { name: "並び順", value: sort, options: sortOptionsOf(target), labels: SORT_LABELS, onChange: (next) => changeSort(next as ListSort) },
          { name: "形式", value: format, options: FORMAT_OPTIONS, labels: FORMAT_LABELS, onChange: (next) => changeFormat(next as ListFormat) },
        ]
      : [];
  const viewSwitches: ViewSwitch[] = [
    ...(readToggle ? [{ label: "既読も表示", checked: includeRead, onChange: (on: boolean) => toggleParam("read", "1", on) }] : []),
    ...(importanceFilter ? [{ label: "重要度4以上だけ", checked: importantOnly, onChange: (on: boolean) => toggleParam("min", "4", on) }] : []),
  ];

  const listActions = (
    <>
      {canMarkAll ? (
        <span className="flex">
          {/* Said in full to a screen reader and on hover; the words shown are short, so that the name of the list keeps its room. */}
          <Button className="rounded-r-none!" aria-label="すべて既読にする" title="すべて既読にする" disabled={markingAll} onClick={() => void runMarkAll(markAllRead)}>
            すべて既読
          </Button>
          <MarkOlderMenu
            disabled={markingAll}
            onChoose={(period) => void runMarkAll(() => markOlderRead(period))}
            onChooseAbove={aboveChosen !== null ? () => void runMarkAll(() => markAboveRead(aboveChosen)) : undefined}
          />
        </span>
      ) : null}
      {/* While rows are held, the button that reads the list again says how many: it takes their place, as a
          text button more beside 既読 leaves the list's name no room in a narrow list. */}
      {held.length > 0 && !refreshing ? (
        <Button variant="primary" onClick={() => void refreshByUser()} title={`新しい記事が${held.length}件あります。押すと一覧に入れます`}>
          新着{held.length}件
        </Button>
      ) : (
        <Button
          className="icon-button px-0!"
          aria-label={refreshing ? "読み直し中…" : "読み直す"}
          title={refreshing ? "読み直し中…" : "読み直す"}
          onClick={() => void refreshByUser()}
          disabled={refreshing}
        >
          <RefreshIcon />
        </Button>
      )}
    </>
  );
  const listPane = isAnnotations ? (
    <AnnotationList selected={focusAnnotation} timeZone={timeZone} now={now()} moveRef={annotationMove} />
  ) : isEvents ? (
    <EventList
      title={title}
      actions={listActions}
      state={{
        // Until the views are known the list is not fetched, and is no more done than while it is.
        pending: list.isPending,
        error: list.isError ? list.error : null,
        retry: () => void list.refetch(),
        hasMore: list.hasNextPage,
        loadingMore: list.isFetchingNextPage,
        loadMore: () => void list.fetchNextPage(),
      }}
      settingsPath={category ? categorySettingsPath(category.id) : null}
      events={items}
      selectedId={current}
      to={articlePath}
      timeZone={timeZone}
      now={now()}
    />
  ) : (
    <section aria-label="記事の一覧" className="flex h-full min-h-0 flex-col bg-surface">
      <header className="flex flex-col gap-xs border-b border-outline px-lg py-sm">
        {/* One row: the name, and the buttons at its right. The buttons go below the name only when it would keep
            less than six characters beside them, as on a narrow screen with larger text; they wrap among
            themselves when even one row cannot hold them all. */}
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <h1 className="min-w-0 grow basis-[6em] truncate type-headline-md" title={title}>
            {title}
          </h1>
          <div className="flex flex-wrap gap-sm">
            {listActions}
            <ViewMenu choices={viewChoices} switches={viewSwitches} />
          </div>
        </div>
        {/* Narrowed to the important articles: said where it is seen, as the switch itself is in the menu. */}
        {importantOnly ? (
          <p data-list-narrowed className="flex flex-wrap items-center gap-x-sm type-label-sm text-on-surface-muted">
            重要度4以上だけを表示しています
            <Button variant="quiet" size="sm" onClick={() => toggleParam("min", "4", false)}>
              絞り込みを解除
            </Button>
          </p>
        ) : null}
        {/* What belongs to this list alone, in a row of its own; most lists have none. */}
        <div className="flex flex-wrap gap-x-lg gap-y-xs empty:hidden">
          {/* Below the name rather than beside 読み直す: a button more there leaves the list's name no room.
              An event category lists events by day and takes no feeds; it never reaches this header anyway. */}
          {view === "category" && category?.kind === "news" && categories.data ? <AddFeedDialog categories={categories.data} category={category} /> : null}
          {(view === "feeds" || view === "uncategorized") && categories.data ? <AddFeedDialog categories={categories.data} /> : null}
          {view === "feed" && feed ? <FeedOptionsDialog feed={feed} /> : null}
          {/* The site the feed belongs to, known once a fetch has told it; never guessed from the feed's address. */}
          {view === "feed" && feed?.siteUrl ? (
            <a href={feed.siteUrl} target="_blank" rel="noopener noreferrer" className="tap self-center type-body-md text-primary underline underline-offset-4">
              サイトを開く
            </a>
          ) : null}
          {/* The article in the article pane, the one the name was chosen in, gives the category to start in. */}
          {isMention && mentionName.length > 0 ? <AddTopicButton draft={mentionName} categoryId={opened?.categoryId ?? null} /> : null}
          {digestTarget ? <SummarizeList target={digestTarget} /> : null}
          {isSearch ? (
            <>
              <span className="inline-flex items-center gap-xs type-body-md">
                <label htmlFor={narrowingId}>絞り込み</label>
                <select id={narrowingId} value={narrowing} onChange={(event) => setNarrowing(event.target.value)} className={SELECT}>
                  <option value="">すべて</option>
                  {categories.data && categories.data.length > 0 ? (
                    <optgroup label="カテゴリ">
                      {categories.data.map((entry) => (
                        <option key={entry.id} value={`c:${entry.slug}`}>
                          {entry.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {feeds.data && feeds.data.length > 0 ? (
                    <optgroup label="購読フィード">
                      {feeds.data.map((entry) => (
                        <option key={entry.id} value={`f:${entry.id}`}>
                          {entry.title}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </span>
              <Checkbox label="未読だけ" checked={searchUnread} onChange={(event) => toggleParam("unread", "true", event.target.checked)} />
              <Checkbox label="スターだけ" checked={searchStarred} onChange={(event) => toggleParam("starred", "true", event.target.checked)} />
              {/* The words and the narrowing are saved; whether only unread or starred articles are shown is not. */}
              <SaveSearchButton
                search={{
                  query: words,
                  ...(searchCategory ? { categoryId: searchCategory.id } : {}),
                  ...(searchFeedId !== undefined ? { feedId: searchFeedId } : {}),
                }}
              />
            </>
          ) : null}
          {inCategory && category ? <CategorySettingsLink to={categorySettingsPath(category.id)} className="self-center" /> : null}
        </div>
      </header>
      {/* Above the scrolling rows, so that it stays in view: an empty list alone does not say that the fetches fail. */}
      {view === "feed" && feed ? <FeedStatusBanner feed={feed} /> : null}
      <div
        ref={setListScroll}
        data-list-scroll
        onScroll={(event) => {
          positions.current.set(listKey, event.currentTarget.scrollTop);
          findTop();
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {/* The morning starts here: the digest stands above the unread articles it sums up, and scrolls away with them. */}
        {view === "unread" ? <LatestDigest to={articlePath} afterRead={afterDigestRead} /> : null}
        {/* A next page that could not be loaded is said below the rows, where the reader is. */}
        {wordsProblem !== null ? <ErrorNotice message={wordsProblem} /> : null}
        {active.isError && !active.isFetchNextPageError ? <ErrorNotice error={active.error} onRetry={() => void active.refetch()} /> : null}
        {awaitedFailed ? (
          <ErrorNotice
            message={`${inCategory ? "カテゴリ" : "購読フィード"}を読み込めませんでした。${messageFor(awaitedFailed.error)}`}
            onRetry={() => void awaitedFailed.refetch()}
          />
        ) : null}
        {active.isPending && !active.isError && awaitedFailed === null && !(isSearch && words.length === 0) && wordsProblem === null && !(isMention && mentionName.length === 0) ? <Loading /> : null}
        {isSearch && (words.length === 0 || (results.isSuccess && items.length === 0)) ? (
          <SearchEmpty words={words} narrowed={narrowed} onWiden={widen} />
        ) : null}
        {isMention && (mentionName.length === 0 || (mentionList.isSuccess && items.length === 0)) ? <MentionEmpty name={mentionName} /> : null}
        {isSaved && savedSearch && results.isSuccess && items.length === 0 ? (
          <p className="p-lg type-body-md text-on-surface-muted">
            {includeRead
              ? `「${savedSearch.query}」に一致する記事はありません。`
              : `「${savedSearch.query}」に一致する未読の記事はありません。既読も表示すると、読んだ記事を確かめられます。`}
          </p>
        ) : null}
        {!isSearch && !isMention && list.isSuccess && items.length === 0 ? (
          <EmptyList
            view={view}
            hasSources={(categories.data?.length ?? 1) > 0 || (feeds.data?.length ?? 0) > 0}
            includeRead={readToggle && includeRead}
            importantOnly={importantOnly}
            onWiden={() => toggleParam("min", "4", false)}
          />
        ) : null}
        <ul ref={listRows}>
          {expandedList
            ? items.map((item) => (
                <ExpandedArticle
                  key={item.id}
                  summary={item}
                  seen={seenIds.has(item.id)}
                  target={item.id === topItem?.id}
                  root={listScrollElement}
                  sourceName={sourceName(item)}
                  timeZone={timeZone}
                  now={listMinute}
                  onSeen={markSeen}
                  onShown={shown}
                  onHeadline={() => bringToTop(item.id)}
                >
                  <ArticleView {...articleViewProps(item.id)} backTo={null} onHeadline={() => bringToTop(item.id)} />
                </ExpandedArticle>
              ))
            : items.map((item) => (
                <ArticleRow
                  key={item.id}
                  article={item}
                  to={articlePath(item.id)}
                  selected={item.id === current}
                  sourceName={oneSource ? null : sourceName(item)}
                  timeZone={timeZone}
                  now={listMinute}
                  time={recentlyRead ? "read" : "updated"}
                  excerpt={excerpts.get(item.id)?.excerpt ?? null}
                  excerptFromNote={excerpts.get(item.id)?.excerptFromNote ?? false}
                  terms={terms}
                  compact={compact}
                />
              ))}
        </ul>
        <LoadMore list={active} scroller={listScroll} />
        {items.length > 0 && active.isSuccess && !active.hasNextPage ? (
          <div data-list-end className="flex flex-col items-center gap-sm p-lg type-body-md">
            <p className="text-on-surface-muted">一覧の最後です</p>
            {openNextFromEnd ? <Button onClick={openNextFromEnd}>未読のある次の項目を開く</Button> : null}
          </div>
        ) : null}
        {/* Room below the last row, so that it too can go past the top. */}
        {scrollReadOn ? <div aria-hidden="true" data-scroll-read-room style={{ height: listHeight }} /> : null}
      </div>
    </section>
  );

  return (
    <div ref={root} className="flex h-full min-h-0">
      {/* Read out when a key meets the end of the list. The focus stays where it is. */}
      <div aria-live="polite" data-list-end-said className="sr-only">
        {endSaid > 0 ? <span key={endSaid}>一覧の最後です</span> : null}
      </div>
      {showList ? (
        alone ? (
          <div className="min-w-0 flex-1">{listPane}</div>
        ) : (
          <div data-pane="list" className="relative shrink-0 border-r border-outline" style={{ width: panes.shown.list }}>
            {listPane}
            <PaneResizer
              label="記事の一覧の幅"
              width={panes.shown.list}
              min={PANES.list.min}
              max={panes.widest("list")}
              onResize={(width) => panes.set("list", width)}
              onReset={() => panes.reset("list")}
            />
          </div>
        )
      ) : null}
      {showArticle ? (
        <div ref={articlePane} data-article-scroll className="min-w-0 flex-1 overflow-y-auto bg-surface">
          {showList ? null : <h1 className="sr-only">{title}</h1>}
          {articleId === null ? (
            <p className="p-xl type-body-md text-on-surface-muted">記事を選ぶと、ここに本文が表示されます。</p>
          ) : (
            <ArticleView
              key={articleId}
              {...articleViewProps(articleId)}
              backTo={alone ? listPath : null}
              neighbors={neighbors}
              focusMode={focusOffered ? { on: focusMode, onToggle: () => setFocusMode(!focusMode) } : null}
              focusAnnotation={focusAnnotation}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}
