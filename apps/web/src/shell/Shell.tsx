import * as Dialog from "@radix-ui/react-dialog";
import {
  budgetWarningLabel,
  buildNav,
  checkSearchWords,
  FEED_STATE_LABEL,
  hideEmptyEntries,
  listKey,
  nextEventCategory,
  parseListKey,
  providerFailureLabel,
  SAVED_SEARCHES_LABEL,
  stepTarget,
  type FeedState,
  type ListTarget,
  type NavEntry,
  type NavModel,
} from "@smarternews/client";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useArticle, useAttention, useCategories, useCounts, useFeeds, useLatestDigest, useProviders, useSavedSearches } from "../api/queries.ts";
import { useApp } from "../app/context.ts";
import { unfold, useCollapsed } from "../lib/collapsed.ts";
import { useFetchAllCompletion, useFetchAllFeedsNow } from "../lib/fetch-now.ts";
import { useHideRead } from "../lib/hide-read.ts";
import { useHotkeys } from "../lib/keys.ts";
import { setFocusMode, useFocusMode } from "../lib/focus-mode.ts";
import { useLayout } from "../lib/layout.ts";
import { PANES, usePanes } from "../lib/panes.ts";
import { usePageTitle } from "../lib/title.ts";
import { isOnList, listPathOf } from "../lib/paths.ts";
import { FeedDeletionDialog } from "../settings/FeedDeletionDialog.tsx";
import { PaneResizer } from "../ui/PaneResizer.tsx";
import { Button } from "../ui/controls.tsx";
import { JumpDialog } from "./JumpDialog.tsx";
import { EntryMenu, openEntryMenu, useNavDrag, useNavMoves } from "./order.tsx";
import { SavedSearchMenu } from "./saved-searches.tsx";

const KEYS: Array<[string, string]> = [
  ["j", "次の記事"],
  ["k", "前の記事"],
  ["s", "スターの切り替え"],
  ["m", "既読と未読の切り替え"],
  ["x", "生成記事の外れの印の切り替え。付けると既読にする"],
  ["o", "主な出典を新しいタブで開く"],
  ["c", "記事のタイトルとURLをMarkdownのリンクとしてコピーする"],
  ["w", "全文の取得と、配信された内容との切り替え"],
  ["h", "選んだ文字列をハイライトする"],
  ["f", "集中モードの切り替え。左のペインと一覧を隠して、開いた記事だけを表示する"],
  ["Space", "本文を1画面分送る。本文の末尾なら次の記事"],
  ["Shift+Space", "本文を1画面分戻す。本文の先頭なら前の記事"],
  ["Shift+A", "表示中の一覧をすべて既読にする"],
  ["Shift+M", "選んだ記事より上の未読を既読にする"],
  ["z", "知らせの操作（取り消す、もう一度試すなど）"],
  ["r", "一覧と件数を読み直す"],
  ["u", "既読も表示するかを切り替える"],
  ["Shift+J", "左のペインの次の項目"],
  ["Shift+K", "左のペインの前の項目"],
  ["g a", "「未読」へ移る"],
  ["g s", "「スター」へ移る"],
  ["g e", "次のイベントのカテゴリへ移る"],
  ["g r", "「最近読んだ記事」へ移る"],
  ["g u", "名前を打って、カテゴリか購読フィードへ移る"],
  ["Shift+F10", "フォーカスのあるカテゴリ、購読フィード、保存した検索で、項目のメニューを開く（並べ替え、登録の解除、改名、削除）"],
  ["/", "検索欄へ移る"],
  ["?", "この一覧を開く"],
];

/** The id of the search box, which the `/` key puts the focus in. */
const SEARCH_BOX = "article-search";

/**
 * The search box at the top of the left pane. Enter opens the results over every article; spaces alone do
 * nothing. While results are shown, it holds their words.
 */
function SearchBox({ onNavigate }: { onNavigate?: () => void }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const onResults = pathname === "/search" || pathname.startsWith("/search/");
  const shown = onResults ? (params.get("q") ?? "") : null;
  const [value, setValue] = useState(shown ?? "");
  // Why the words were not searched; gone once they change.
  const [problem, setProblem] = useState<string | null>(null);
  const problemId = useId();
  useEffect(() => {
    if (shown !== null) setValue(shown);
  }, [shown]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const words = value.trim();
    if (words.length === 0) return;
    // Words the server refuses are refused here, where they can be put right.
    const tooLong = checkSearchWords(words);
    setProblem(tooLong);
    if (tooLong !== null) return;
    void navigate(`/search?q=${encodeURIComponent(words)}`);
    onNavigate?.();
    // The results are where the keyboard goes on: j and k move through them.
    document.getElementById("content")?.focus();
  }
  return (
    <form role="search" onSubmit={submit} className="flex flex-col gap-xs px-xs">
      <input
        id={SEARCH_BOX}
        type="search"
        aria-label="記事を検索"
        aria-invalid={problem !== null ? true : undefined}
        aria-describedby={problem !== null ? problemId : undefined}
        placeholder="記事を検索"
        enterKeyHint="search"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setProblem(null);
        }}
        className="tap w-full min-w-0 rounded-md border border-outline-strong bg-surface px-sm py-xs type-body-md text-on-surface placeholder:text-on-surface-muted aria-invalid:border-error"
      />
      {problem !== null ? (
        <p id={problemId} className="type-label-sm text-error">
          {problem}
        </p>
      ) : null}
    </form>
  );
}

const ITEM = "tap flex min-w-0 flex-1 items-center justify-between gap-sm rounded-md px-sm py-xs type-body-md";

function NavItem({
  to,
  label,
  attention,
  fresh = false,
  onNavigate,
}: {
  to: string;
  label: string;
  /** True while there is something behind the entry that was never opened: said beside the name as "新着". */
  fresh?: boolean;
  /** The attention items not yet dismissed, shown in the warning colour and read out as what they are. */
  attention?: number;
  onNavigate?: () => void;
}) {
  return (
    <NavLink to={to} onClick={onNavigate} className={({ isActive }) => `${ITEM} ${isActive ? "bg-selected font-semibold" : ""}`}>
      <span className="min-w-0 truncate">{label}</span>
      {fresh ? (
        <>
          {/* Read out apart from the name: the two would otherwise run together as one word. */}
          <span className="sr-only">、</span>
          <span className="shrink-0 type-label-sm text-primary">新着</span>
        </>
      ) : null}
      {attention ? (
        <>
          {/* Read out apart from the name, and as what the number counts. */}
          <span className="sr-only">{`、注意${attention}件`}</span>
          <span aria-hidden="true" className="tabular-nums text-warning">
            {attention}
          </span>
        </>
      ) : null}
    </NavLink>
  );
}

const STATE_COLOR: Record<FeedState, string> = { gone: "text-error", failed: "text-error", stale: "text-warning", paused: "text-on-surface-muted" };
/** What the mark on a folded category says: the state belongs to a feed below it, not to the category. */
const HIDDEN_STATE_LABEL: Record<FeedState, string> = {
  gone: "配信を終えた購読フィードがあります",
  failed: "取得に失敗した購読フィードがあります",
  stale: "更新が止まった購読フィードがあります",
  paused: "一時停止中の購読フィードがあります",
};

/**
 * The mark of a feed whose fetches went wrong, told by its shape as well as its colour: a triangle with "!" for a
 * failed fetch and for a feed the site answers is gone, a clock for no new item for long, two bars for a pause. Its
 * name, which tells a gone feed from a failing one, is read out and shown on hover.
 */
function FeedStateIcon({ state, label = FEED_STATE_LABEL[state] }: { state: FeedState; label?: string }) {
  return (
    <span role="img" aria-label={label} title={label} className={`feed-state-icon ${STATE_COLOR[state]}`}>
      <svg aria-hidden="true" viewBox="0 0 16 16" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {state === "failed" || state === "gone" ? (
          <>
            <path d="M8 1.75 14.5 13.5h-13z" />
            <path d="M8 6v3.5M8 11.5v.25" />
          </>
        ) : state === "stale" ? (
          <>
            <circle cx="8" cy="8" r="6.25" />
            <path d="M8 4.5V8l2.5 1.5" />
          </>
        ) : (
          <path d="M5.75 3.5v9M10.25 3.5v9" strokeWidth="2" />
        )}
      </svg>
    </span>
  );
}

const COUNT_KIND = { unread: "未読", starred: "スター" } as const;

/**
 * The frame before a feed's name, one letter square: the icon of its site through the relay, or nothing when it
 * has none or the picture cannot be loaded. The frame stays either way, so the names below a category start at
 * one place. The name beside it is what is read out.
 */
function FeedIcon({ url }: { url: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span aria-hidden="true" data-feed-icon="" className="feed-icon">
      {url !== null && failed !== url ? <img src={url} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setFailed(url)} /> : null}
    </span>
  );
}

/** An entry that opens a list of articles. It is current on that list and on an article opened from it. */
function ListItem({
  entry,
  to,
  count = entry.unread,
  countKind = "unread",
  holdsCurrent = false,
  state = entry.state,
  stateLabel,
  icon,
  onNavigate,
}: {
  entry: NavEntry;
  to: string;
  /** For an entry below a category: the icon of a feed, or null for none. Left out for every other entry, which has no frame for one. */
  icon?: string | null;
  count?: number;
  /** What the number counts, read out with it: unread articles, or starred ones beside "スター". */
  countKind?: keyof typeof COUNT_KIND;
  /** True for a folded category whose hidden entry is the one that is open: the row shows where the reader is. */
  holdsCurrent?: boolean;
  /** The mark beside the name: the feed's own state, or that of the feeds hidden below a folded category. */
  state?: FeedState;
  stateLabel?: string;
  onNavigate?: () => void;
}) {
  const current = isOnList(to, useLocation().pathname);
  return (
    <Link
      to={to}
      onClick={onNavigate}
      aria-current={current ? "page" : undefined}
      title={entry.label}
      draggable={false}
      className={`${ITEM} ${current || holdsCurrent ? "bg-selected font-semibold" : ""}`}
    >
      {icon !== undefined ? <FeedIcon url={icon} /> : null}
      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
      {state ? (
        <>
          {/* Read out apart from the name: the two would otherwise run together as one word. */}
          <span className="sr-only">、</span>
          <FeedStateIcon state={state} label={stateLabel} />
        </>
      ) : null}
      {count > 0 ? (
        <>
          {/* Read out apart from the name, and as what the number counts. */}
          <span className="sr-only">{`、${COUNT_KIND[countKind]}${count}件`}</span>
          <span aria-hidden="true" className="tabular-nums text-on-surface-muted">
            {count}
          </span>
        </>
      ) : null}
    </Link>
  );
}

/**
 * The views, the enabled categories with what is below them, the feeds without a category, and the two
 * management pages. A category that has subscribed feeds can be folded.
 */
/**
 * Fetches every subscribed feed now, from where the feeds are listed: the one control of a heading's row in the
 * pane (see DESIGN.md). It says "取得中…" for as long as a feed waits, whichever screen asked.
 */
function FetchAllButton() {
  const { fetching, fetchAll } = useFetchAllFeedsNow();
  return (
    <button
      type="button"
      aria-label="すべての購読フィードをいま取得"
      onClick={() => void fetchAll()}
      disabled={fetching}
      className="shrink-0 cursor-pointer rounded-sm border border-outline-strong bg-surface px-sm type-label-sm text-on-surface hover:border-primary disabled:cursor-not-allowed disabled:opacity-50"
    >
      {fetching ? "取得中…" : "いま取得"}
    </button>
  );
}

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  // What is drawn, dragged and moved by the menu is what is shown: a move then never passes a hidden feed by.
  const { shown: model, pathOf: pathOfTarget, failed } = useNavModels();
  const feeds = useFeeds().data;
  const attention = useAttention().data?.count ?? 0;
  // The latest digest of a period that no screen has shown in full yet.
  const latestDigest = useLatestDigest().data;
  const freshDigest = latestDigest != null && latestDigest.openedAt === null;
  const collapsed = useCollapsed();
  const { pathname } = useLocation();
  const pathOf = (entry: NavEntry) => pathOfTarget(entry.target) ?? "/unread";
  // The fold buttons take a column of their own. It exists only once something can be folded.
  const foldable = model.groups.some((group) => group.children.length > 0);
  const savedHeading = useId();
  const savedIds = model.savedSearches.flatMap((entry) => (entry.target.type === "savedSearch" ? [entry.target.savedSearchId] : []));

  const navigate = useNavigate();
  const element = useRef<HTMLDivElement>(null);
  const move = useNavMoves();
  const { drag, onPointerDown } = useNavDrag({
    nav: element,
    model,
    onMove: move,
    unfold,
  });
  const [leaving, setLeaving] = useState<number | null>(null);
  // The row the dialog was opened from, or the first entry once that row is gone.
  const leavingRow = useRef<number | null>(null);
  if (leaving !== null) leavingRow.current = leaving;
  const leavingFeed = feeds?.find((feed) => feed.id === leaving);
  const icons = useMemo(() => new Map(feeds?.map((feed) => [feed.id, feed.iconUrl])), [feeds]);
  /** The icon of a feed entry, null when it has none; undefined for any other entry. */
  const iconOf = (entry: NavEntry) => (entry.target.type === "feed" ? (icons.get(entry.target.feedId) ?? null) : undefined);
  const menu = (entry: NavEntry, link: ReactElement) => (
    <EntryMenu entry={entry} model={model} onMove={move} onUnsubscribe={setLeaving}>
      {link}
    </EntryMenu>
  );

  return (
    <nav aria-label="項目" className="flex h-full flex-col bg-background">
      {/* The lists scroll in here. The management pages below stay in view however many feeds there are. */}
      <div
        ref={element}
        onPointerDown={onPointerDown}
        onDragStart={(event) => event.preventDefault()}
        className="relative flex min-h-0 flex-1 flex-col gap-lg overflow-y-auto p-sm"
      >
        <SearchBox onNavigate={onNavigate} />
        <NavFetchFailure failed={failed} />
        <ul className="flex flex-col gap-px">
          {model.views.map((entry) => (
            <li key={listKey(entry.target)} className="flex">
              {/* Beside "スター" stands the number of starred articles, not of unread ones. */}
              {entry.target.type === "starred" ? (
                <ListItem entry={entry} to={pathOf(entry)} count={model.starred} countKind="starred" onNavigate={onNavigate} />
              ) : (
                <ListItem entry={entry} to={pathOf(entry)} onNavigate={onNavigate} />
              )}
            </li>
          ))}
          {/* Not a list of articles: it stays below 注釈, and Shift+J and Shift+K pass it by. */}
          <li className="flex">
            <NavItem to="/digests" label="ダイジェスト" fresh={freshDigest} onNavigate={onNavigate} />
          </li>
        </ul>
        {model.savedSearches.length > 0 ? (
          <div className="flex flex-col gap-px">
            <h2 id={savedHeading} className="px-sm pb-xs type-label-sm text-on-surface-muted">
              {SAVED_SEARCHES_LABEL}
            </h2>
            <ul aria-labelledby={savedHeading} className="flex flex-col gap-px">
              {model.savedSearches.map((entry) => (
                <li key={listKey(entry.target)} onKeyDown={openEntryMenu} className="flex">
                  <SavedSearchMenu entry={entry} shown={savedIds}>
                    <ListItem entry={entry} to={pathOf(entry)} onNavigate={onNavigate} />
                  </SavedSearchMenu>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="flex flex-col gap-px">
          <div className="flex items-center justify-between gap-sm px-sm pb-xs">
            <h2 className="type-label-sm text-on-surface-muted">カテゴリ</h2>
            {feeds && feeds.length > 0 ? <FetchAllButton /> : null}
          </div>
          <ul className="flex flex-col gap-px">
            {model.groups.map((group) => {
              const key = listKey(group.entry.target);
              const folded = collapsed.isCollapsed(key);
              const childIsCurrent = group.children.some((child) => isOnList(pathOf(child), pathname));
              return (
                <li key={key} data-drop-over={drag?.over?.key === key ? drag.over.state : undefined} className="nav-group flex flex-col gap-px">
                  <div
                    data-nav-key={key}
                    data-dragging={drag?.key === key ? "" : undefined}
                    onKeyDown={openEntryMenu}
                    className="nav-row flex items-center"
                  >
                    {group.children.length > 0 ? (
                      <button
                        type="button"
                        aria-expanded={!folded}
                        aria-controls={`nav-group-${key}`}
                        aria-label={`${group.entry.label}の下の項目`}
                        onClick={() => collapsed.toggle(key)}
                        className="nav-fold flex shrink-0 items-center justify-center self-stretch rounded-sm text-on-surface-muted"
                      >
                        <span aria-hidden="true" className={`inline-block type-label-sm ${folded ? "-rotate-90" : ""}`}>
                          ▾
                        </span>
                      </button>
                    ) : foldable ? (
                      <span aria-hidden="true" className="nav-fold shrink-0" />
                    ) : null}
                    {menu(
                      group.entry,
                      <ListItem
                        entry={group.entry}
                        to={pathOf(group.entry)}
                        holdsCurrent={folded && childIsCurrent}
                        // Folded, the feeds below cannot show their marks: the row shows the strongest of them.
                        state={folded ? group.childState : undefined}
                        stateLabel={group.childState ? HIDDEN_STATE_LABEL[group.childState] : undefined}
                        onNavigate={onNavigate}
                      />,
                    )}
                  </div>
                  {group.children.length > 0 ? (
                    <ul id={`nav-group-${key}`} hidden={folded} className={folded ? "" : "flex flex-col gap-px"}>
                      {folded
                        ? null
                        : group.children.map((child) => (
                            <li
                              key={listKey(child.target)}
                              data-nav-key={listKey(child.target)}
                              data-dragging={drag?.key === listKey(child.target) ? "" : undefined}
                              onKeyDown={openEntryMenu}
                              className="nav-row nav-child flex"
                            >
                              {/* Every entry below a category has the frame of an icon, so that their names start at one place. */}
                              {menu(child, <ListItem entry={child} to={pathOf(child)} icon={iconOf(child) ?? null} onNavigate={onNavigate} />)}
                            </li>
                          ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
        {drag && drag.lineTop !== null ? <div data-drop-line aria-hidden="true" className="nav-drop-line" style={{ top: `${drag.lineTop}px` }} /> : null}
        {drag ? (
          // What is being dragged, carried beside the pointer so that it is plain that something is held.
          <div data-drag-ghost aria-hidden="true" className="nav-drag-ghost type-body-md" style={{ left: `${drag.x + 12}px`, top: `${drag.y + 8}px` }}>
            {drag.label}
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col gap-px border-t border-outline p-sm">
        <h2 className="px-sm pb-xs type-label-sm text-on-surface-muted">管理</h2>
        <ul className="flex flex-col gap-px">
          <li className="flex">
            <NavItem to="/settings" label="設定" onNavigate={onNavigate} />
          </li>
          <li className="flex">
            <NavItem to="/runs" label="実行履歴" attention={attention} onNavigate={onNavigate} />
          </li>
        </ul>
      </div>
      <FeedDeletionDialog
        feed={leavingFeed}
        pauseWhere="設定の購読フィード"
        onDone={() => setLeaving(null)}
        // The list that was open is gone with the feed.
        onDeleted={(feed) => {
          if (isOnList(`/f/${feed.id}`, pathname)) void navigate("/unread");
        }}
        returnFocus={() =>
          element.current?.querySelector<HTMLElement>(`[data-nav-key="feed-${leavingRow.current}"] a`) ?? element.current?.querySelector<HTMLElement>("a")
        }
      />
    </nav>
  );
}

/** The list of the left pane that is open, with an article opened from it or not; null on any other page. */
function currentEntry(model: NavModel, pathname: string, pathOf: (target: ListTarget) => string | null): ListTarget | null {
  const entries = [...model.views, ...model.savedSearches, ...model.groups.flatMap((group) => [group.entry, ...group.children])];
  return (
    entries.find((entry) => {
      const path = pathOf(entry.target);
      return path !== null && isOnList(path, pathname);
    })?.target ?? null
  );
}

/**
 * The entries of the left pane: `full` holds every one, `shown` those the pane shows — without the entries that
 * have no unread article when this browser hides them. The open entry is found in `full`, so that it stays.
 */
function useNavModels(): {
  full: NavModel;
  shown: NavModel;
  current: ListTarget | null;
  pathOf: (target: ListTarget) => string | null;
  failed: NavFetch[];
} {
  const countsQuery = useCounts();
  const categoriesQuery = useCategories();
  const feedsQuery = useFeeds();
  const counts = countsQuery.data;
  const categories = categoriesQuery.data;
  const feeds = feedsQuery.data;
  // Only what failed with nothing to show: a fetch again that fails leaves the pane as it was, and says nothing.
  const failed = (
    [
      ["カテゴリ", categoriesQuery],
      ["購読フィード", feedsQuery],
      ["件数", countsQuery],
    ] as const
  )
    .filter(([, query]) => query.isError && query.data === undefined)
    .map(([name, query]) => ({ name, refetch: () => void query.refetch() }));
  const savedSearches = useSavedSearches().data;
  const hideRead = useHideRead();
  const { pathname } = useLocation();
  const full = useMemo(
    () => buildNav({ categories: categories ?? [], feeds: feeds ?? [], counts, savedSearches: savedSearches ?? [] }),
    [categories, feeds, counts, savedSearches],
  );
  const pathOf = (target: ListTarget) => listPathOf(target, (categoryId) => categories?.find((category) => category.id === categoryId)?.slug);
  const current = currentEntry(full, pathname, pathOf);
  const currentKey = current === null ? null : listKey(current);
  const counted = counts !== undefined;
  const shown = useMemo(
    () => (hideRead ? hideEmptyEntries(full, { current: currentKey === null ? null : parseListKey(currentKey), counted }) : full),
    [full, hideRead, currentKey, counted],
  );
  return { full, shown, current, pathOf, failed };
}

/** A list the left pane is made from that could not be loaded. */
interface NavFetch {
  name: string;
  refetch: () => void;
}

/** "カテゴリ", "カテゴリと件数", or "カテゴリ、購読フィード、件数". */
function joinNames(names: string[]): string {
  return names.length === 2 ? `${names[0]}と${names[1]}` : names.join("、");
}

/** One line under the search box: what the pane could not load, and one button that asks for all of it again. */
function NavFetchFailure({ failed }: { failed: NavFetch[] }) {
  if (failed.length === 0) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-sm gap-y-xs px-sm type-label-sm text-error">
      <span>{joinNames(failed.map((entry) => entry.name))}を読み込めませんでした</span>
      <Button size="sm" className="text-on-surface" onClick={() => failed.forEach((entry) => entry.refetch())}>
        もう一度試す
      </Button>
    </div>
  );
}

const OVERLAY = "fixed inset-0 z-40 bg-on-surface/40";

function KeyHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={OVERLAY} />
        <Dialog.Content
          data-hotkeys="off"
          className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(90vw,var(--spacing-list))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-outline bg-surface p-xl"
        >
          <Dialog.Title className="type-headline-md">キー操作</Dialog.Title>
          <Dialog.Description className="pt-xs type-label-sm text-on-surface-muted">
            入力欄で文字を打っている間は働きません。
          </Dialog.Description>
          <dl className="grid grid-cols-[auto_1fr] gap-x-lg gap-y-sm pt-lg type-body-md">
            {KEYS.map(([key, action]) => (
              <div key={key} className="contents">
                <dt>
                  <kbd className="rounded-sm border border-outline px-sm">{key}</kbd>
                </dt>
                <dd>{action}</dd>
              </div>
            ))}
          </dl>
          <div className="flex justify-end pt-lg">
            <Dialog.Close asChild>
              <Button>閉じる</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * The warning above every page once the budget period spent the warning share of the monthly budget. Only
 * shown while a provider costs money: without one, nothing counts towards the budget.
 */
function BudgetWarning() {
  const status = useProviders().data;
  const text = status?.providers.some((provider) => provider.billable) ? budgetWarningLabel(status.budget) : null;
  if (!text) return null;
  return (
    <div role="status" aria-label="月の予算の警告" className="flex flex-wrap items-baseline gap-x-md gap-y-xs border-b border-warning bg-surface px-lg py-sm type-body-md text-warning">
      <span>{text}</span>
      <Link to="/settings/operations#providers" className="underline underline-offset-2">
        プロバイダーの状態
      </Link>
    </div>
  );
}

/**
 * The warning above every page while the latest calls of a provider all failed: nothing is generated until it
 * answers again, and the lists alone do not show that.
 */
function ProviderFailureWarning() {
  const status = useProviders().data;
  const text = status ? providerFailureLabel(status.providers) : null;
  if (!text) return null;
  return (
    <div role="status" aria-label="プロバイダーの失敗の警告" className="flex flex-wrap items-baseline gap-x-md gap-y-xs border-b border-error bg-surface px-lg py-sm type-body-md text-error">
      <span>{text}</span>
      <Link to="/runs" className="underline underline-offset-2">
        実行履歴
      </Link>
      <Link to="/settings/operations#providers" className="underline underline-offset-2">
        プロバイダーの状態
      </Link>
    </div>
  );
}

/** The frame around every page: the navigation pane, or a button that opens it on narrower screens. */
export function Shell() {
  const layout = useLayout();
  const panes = usePanes(layout);
  const focusMode = useFocusMode();
  const [navOpen, setNavOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  // Set once an entry is picked in the jump dialog: the dialogs that close then leave the focus on the content.
  const jumped = useRef(false);
  const toContent = (event: Event) => {
    if (!jumped.current) return;
    event.preventDefault();
    document.getElementById("content")?.focus();
  };
  // A pane opened afterwards gives the focus back as usual when it closes.
  useEffect(() => {
    if (navOpen) jumped.current = false;
  }, [navOpen]);
  const { now } = useApp();
  const navigate = useNavigate();
  const counts = useCounts().data;
  const collapsed = useCollapsed();
  const { full: model, shown, current, pathOf } = useNavModels();
  // Here, because the shell stays while the screens change: a fetch of all asked for on one is announced on any.
  useFetchAllCompletion();
  const open =(target: ListTarget | null | undefined) => {
    const path = target ? pathOf(target) : null;
    if (path !== null) void navigate(path);
  };
  const view = (type: ListTarget["type"]) => model.views.find((entry) => entry.target.type === type)?.target;
  useHotkeys(
    {
      "?": () => setHelpOpen(true),
      // The words left from an earlier search are selected, so that what is typed replaces them. On a narrower
      // screen the box is in the pane behind the button: opening it focuses the box, its first field, and selects
      // its words. A pane open already has the box at hand.
      "/": () => {
        // The box is in the pane focus mode hides: the pane comes back first.
        if (focusMode) flushSync(() => setFocusMode(false));
        if (layout === "wide" || navOpen) {
          const box = document.getElementById(SEARCH_BOX);
          if (box instanceof HTMLInputElement) {
            box.focus();
            box.select();
          }
        } else setNavOpen(true);
      },
      // Through the entries the pane shows: the hidden ones are passed by.
      "Shift+J": () => open(stepTarget(shown, current, 1, collapsed.isCollapsed)),
      "Shift+K": () => open(stepTarget(shown, current, -1, collapsed.isCollapsed)),
      "g a": () => open(view("unread")),
      "g s": () => open(view("starred")),
      "g e": () => open(nextEventCategory(model, current)),
      "g r": () => open(view("recentlyRead")),
      "g u": () => {
        jumped.current = false;
        setJumpOpen(true);
      },
    },
    { now },
  );
  // The reader fetches the same article, so this reads it from the cache.
  const articleId = Number(useParams().articleId);
  const openArticle = useArticle(Number.isInteger(articleId) && articleId > 0 ? articleId : null).data;
  usePageTitle(counts?.unread, openArticle?.translatedTitle ?? openArticle?.title);

  return (
    <div className="flex h-full">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-sm focus:left-sm focus:z-50 focus:rounded-md focus:border focus:border-primary focus:bg-surface focus:px-md focus:py-xs"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("content")?.focus();
        }}
      >
        内容へ移動
      </a>
      {/* In focus mode the article is alone: the pane comes back with the `f` key or the button under the body. */}
      {layout === "wide" && !focusMode ? (
        <aside className="relative shrink-0 border-r border-outline" style={{ width: panes.shown.nav }}>
          <Nav />
          <PaneResizer
            label="項目の一覧の幅"
            width={panes.shown.nav}
            min={PANES.nav.min}
            max={panes.widest("nav")}
            onResize={(width) => panes.set("nav", width)}
            onReset={() => panes.reset("nav")}
          />
        </aside>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        {layout !== "wide" ? (
          <header className="flex items-center gap-md border-b border-outline bg-background px-lg py-sm">
            <Dialog.Root open={navOpen} onOpenChange={setNavOpen}>
              <Dialog.Trigger asChild>
                <Button aria-label="項目を開く">項目</Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className={OVERLAY} />
                {/* Over the article, the pane takes only the keys that move between entries and screens. */}
                <Dialog.Content data-hotkeys="nav" onCloseAutoFocus={toContent} className="fixed inset-y-0 left-0 z-50 w-[min(80vw,var(--spacing-drawer))] border-r border-outline bg-background">
                  <Dialog.Title className="sr-only">項目</Dialog.Title>
                  <Dialog.Description className="sr-only">表示する一覧を選びます。</Dialog.Description>
                  <Nav onNavigate={() => setNavOpen(false)} />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <span className="type-label-md">smarternews</span>
          </header>
        ) : null}
        <ProviderFailureWarning />
        <BudgetWarning />
        <main id="content" tabIndex={-1} className="min-h-0 flex-1 focus:outline-none">
          <Outlet />
        </main>
      </div>
      <KeyHelp open={helpOpen} onOpenChange={setHelpOpen} />
      <JumpDialog
        open={jumpOpen}
        onOpenChange={setJumpOpen}
        model={model}
        onCloseAutoFocus={toContent}
        onPick={(target) => {
          jumped.current = true;
          setJumpOpen(false);
          setNavOpen(false);
          open(target);
          // The list is where the keyboard goes on: j and k move through it.
          document.getElementById("content")?.focus();
        }}
      />
    </div>
  );
}

export function NotFound() {
  const location = useLocation();
  return (
    <div className="flex flex-col items-start gap-md p-xl type-body-md">
      <p>このページはありません。</p>
      <p className="break-all text-on-surface-muted">{location.pathname}</p>
      <Link to="/unread" className="text-primary underline underline-offset-4">
        未読の一覧へ
      </Link>
    </div>
  );
}
