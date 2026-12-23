import {
  CATEGORY_NAME_MAX_CHARS,
  IMPORTANCE_MAX,
  IMPORTANCE_MIN,
  MAX_ARTICLES_PER_RUN,
  SCHEDULE_MAX_TIMES,
  TOPIC_FEEDS_MAX,
  TOPIC_QUERIES_MAX,
  TOPIC_QUERY_MAX_CHARS,
  TOPIC_TEXT_MAX_CHARS,
  WINDOW_DAYS_MAX,
  WINDOW_HOURS_MAX,
  type Category,
  type CategoryUpdate,
  type Run,
  type SearchLocale,
  type Topic,
  type TopicUpdate,
} from "@smarternews/core/api";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import {
  ApiError,
  checkText,
  checkTimes,
  checkWholeNumber,
  describeProblem,
  fieldMessage,
  formatDate,
  formatFull,
  linesOf,
  STATUS_LABEL,
  TRIGGER_LABEL,
} from "@smarternews/client";
import {
  useCategories,
  useCounts,
  useFeeds,
  useProviders,
  useRestoreLlmSearch,
  useRuns,
  useTimeZone,
  useTopicMisses,
  useTopics,
  useTopicStats,
} from "../api/queries.ts";
import { useScrollToHash } from "../ui/useScrollToHash.ts";
import { useApp } from "../app/context.ts";
import { usePending } from "../lib/pending.ts";
import { useToast } from "../shell/toast.tsx";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { ScopedFiltersNote } from "./ScopedFiltersNote.tsx";
import { ScopedRulesNote } from "./ScopedRulesNote.tsx";
import { CategoryHistory } from "./CategoryHistory.tsx";
import { TopicHistory } from "./TopicHistory.tsx";
import { TopicRewrite } from "./TopicRewrite.tsx";
import { SiteStatsSection } from "./SiteStats.tsx";
import { TopicStatsSection } from "./TopicStats.tsx";
import { TopicTrialResults, useTopicTrial } from "./TopicTrial.tsx";
import { useInlineEditFocus } from "./inline-edit-focus.ts";
import { Badge, Button, Checkbox, ErrorNotice, Field, Loading } from "../ui/controls.tsx";
import { LANGUAGE_FORMAT_HINT, problemsOf, REGION_FORMAT_HINT, TIME_FORMAT_HINT, type Problems } from "./checks.ts";
import { KIND_LABEL } from "./SettingsPage.tsx";
import { UnsavedGuard, useUnsaved, useUnsavedLeaving } from "../ui/unsaved.tsx";

const SECTION = "flex flex-col gap-md border-b border-outline px-lg py-xl md:px-2xl";

// The number fields of a category: their names and ranges, for the hints, the checks and the server's refusals.
const SCHEDULE = { label: "実行時刻", formatHint: TIME_FORMAT_HINT };
const MIN_IMPORTANCE = { label: "最低重要度", min: IMPORTANCE_MIN, max: IMPORTANCE_MAX };
const MAX_ARTICLES = { label: "件数上限", min: 1, max: MAX_ARTICLES_PER_RUN };
const WINDOW_DAYS = { label: "対象期間（今後の日数）", min: 1, max: WINDOW_DAYS_MAX };
const WINDOW_HOURS = { label: "対象期間（時間）", min: 1, max: WINDOW_HOURS_MAX };

// The fields of a topic.
const TOPIC_TEXT = { label: "トピックの文章" };
const NEW_TOPIC = { label: "新しいトピック" };
const TOPIC_FEEDS = { label: "フィードのURL", formatHint: "https:// で始まるURLを書いてください。" };
const TOPIC_QUERIES = { label: "検索語" };
const TOPIC_LANGUAGE = { label: "検索の言語", formatHint: LANGUAGE_FORMAT_HINT };
const TOPIC_REGION = { label: "検索の地域", formatHint: REGION_FORMAT_HINT };

/** Why the feed URLs of a topic cannot be sent, or null. */
function feedsProblem(feeds: string[]): string | null {
  const isWebUrl = (url: string) => {
    try {
      return /^https?:$/.test(new URL(url).protocol);
    } catch {
      return false;
    }
  };
  const wrong = feeds.findIndex((url) => !isWebUrl(url));
  if (wrong >= 0) return describeProblem({ code: "format" }, TOPIC_FEEDS, wrong + 1);
  return feeds.length > TOPIC_FEEDS_MAX ? describeProblem({ code: "too_big", maximum: TOPIC_FEEDS_MAX, unit: "items" }, TOPIC_FEEDS) : null;
}

/** Why the search words of a topic cannot be sent, or null. */
function queriesProblem(queries: string[]): string | null {
  const long = queries.findIndex((query) => query.length > TOPIC_QUERY_MAX_CHARS);
  if (long >= 0) return describeProblem({ code: "too_big", maximum: TOPIC_QUERY_MAX_CHARS, unit: "chars" }, TOPIC_QUERIES, long + 1);
  return queries.length > TOPIC_QUERIES_MAX ? describeProblem({ code: "too_big", maximum: TOPIC_QUERIES_MAX, unit: "items" }, TOPIC_QUERIES) : null;
}

function generalError(error: unknown) {
  return error && !(error instanceof ApiError && error.kind === "invalid") ? <ErrorNotice error={error} /> : null;
}

// ---- category form -----------------------------------------------------------------------------

function CategoryForm({ category }: { category: Category }) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const isEvent = category.kind === "event";
  const initial = {
    name: category.name,
    schedule: category.schedule.join(", "),
    minImportance: String(category.minImportance),
    maxArticlesPerRun: String(category.maxArticlesPerRun),
    window: String(isEvent ? category.windowDays : category.windowHours),
    enabled: category.enabled,
  };
  const [form, setForm] = useState(initial);
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<unknown>(null);
  const [saving, run] = usePending();
  useUnsaved("カテゴリの設定", JSON.stringify(form) !== JSON.stringify(initial));
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => {
    setForm({ ...form, [name]: event.target.value });
    setProblems((shown) => ({ ...shown, [name]: undefined }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(save);
  };

  async function save() {
    const schedule = checkTimes(form.schedule, { label: SCHEDULE.label, max: SCHEDULE_MAX_TIMES, formatHint: TIME_FORMAT_HINT });
    const minImportance = checkWholeNumber(form.minImportance, MIN_IMPORTANCE);
    const maxArticlesPerRun = checkWholeNumber(form.maxArticlesPerRun, MAX_ARTICLES);
    const span = checkWholeNumber(form.window, isEvent ? WINDOW_DAYS : WINDOW_HOURS);
    const found = problemsOf({
      name: checkText(form.name, { label: "名前", max: CATEGORY_NAME_MAX_CHARS }),
      schedule: schedule.ok ? null : schedule.message,
      minImportance: minImportance.ok ? null : minImportance.message,
      maxArticlesPerRun: maxArticlesPerRun.ok ? null : maxArticlesPerRun.message,
      window: span.ok ? null : span.message,
    });
    setProblems(found ?? {});
    if (found !== null || !schedule.ok || !minImportance.ok || !maxArticlesPerRun.ok || !span.ok) return;
    const patch: CategoryUpdate = {
      name: form.name,
      schedule: schedule.value,
      minImportance: minImportance.value,
      maxArticlesPerRun: maxArticlesPerRun.value,
      ...(isEvent ? { windowDays: span.value } : { windowHours: span.value }),
      enabled: form.enabled,
    };
    try {
      await api.updateCategory(category.id, patch);
      setError(null);
      void client.invalidateQueries({ queryKey: ["category-versions", category.id] });
      await client.invalidateQueries({ queryKey: ["categories"] });
      toast({ message: "カテゴリを保存しました" });
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <form noValidate onSubmit={submit} className="grid max-w-measure grid-cols-1 gap-md sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field label="名前" value={form.name} onChange={set("name")} error={problems.name ?? fieldMessage(error, "name", "名前")} />
      </div>
      <dl className="flex gap-md type-body-md sm:col-span-2">
        <dt className="text-on-surface-muted">種別</dt>
        <dd>{KIND_LABEL[category.kind]}</dd>
      </dl>
      <div className="sm:col-span-2">
        <Field
          label={SCHEDULE.label}
          value={form.schedule}
          onChange={set("schedule")}
          error={problems.schedule ?? fieldMessage(error, "schedule", SCHEDULE)}
          hint="24時間表記の時刻を、コンマで区切って並べます。例は 05:00, 12:00, 18:00。全体設定のタイムゾーンで実行します。"
        />
      </div>
      <Field
        label={MIN_IMPORTANCE.label}
        type="number"
        min={MIN_IMPORTANCE.min}
        max={MIN_IMPORTANCE.max}
        value={form.minImportance}
        onChange={set("minImportance")}
        error={problems.minImportance ?? fieldMessage(error, "minImportance", MIN_IMPORTANCE)}
        hint={`${MIN_IMPORTANCE.min}から${MIN_IMPORTANCE.max}。これより低い話題は記事にしません。`}
      />
      <Field
        label={MAX_ARTICLES.label}
        type="number"
        min={MAX_ARTICLES.min}
        max={MAX_ARTICLES.max}
        value={form.maxArticlesPerRun}
        onChange={set("maxArticlesPerRun")}
        error={problems.maxArticlesPerRun ?? fieldMessage(error, "maxArticlesPerRun", MAX_ARTICLES)}
        hint={`1回の実行で新しく作る記事の数。${MAX_ARTICLES.min}から${MAX_ARTICLES.max}まで。`}
      />
      {isEvent ? (
        <Field
          label={WINDOW_DAYS.label}
          type="number"
          min={WINDOW_DAYS.min}
          max={WINDOW_DAYS.max}
          value={form.window}
          onChange={set("window")}
          error={problems.window ?? fieldMessage(error, "windowDays", WINDOW_DAYS)}
          hint={`この日数以内に開催されるイベントを集めます。${WINDOW_DAYS.min}から${WINDOW_DAYS.max}まで。`}
        />
      ) : (
        <Field
          label={WINDOW_HOURS.label}
          type="number"
          min={WINDOW_HOURS.min}
          max={WINDOW_HOURS.max}
          value={form.window}
          onChange={set("window")}
          error={problems.window ?? fieldMessage(error, "windowHours", WINDOW_HOURS)}
          hint={`この時間以内に公開されたページを集めます。${WINDOW_HOURS.min}から${WINDOW_HOURS.max}まで。`}
        />
      )}
      <div className="flex items-end">
        <Checkbox label="有効" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} />
      </div>
      <div className="sm:col-span-2">{generalError(error)}</div>
      <div className="sm:col-span-2">
        <Button type="submit" variant="primary" disabled={saving}>
          保存する
        </Button>
      </div>
    </form>
  );
}

// ---- topics ------------------------------------------------------------------------------------

/** After a topic of the category was added, changed or removed: its list, its stats and its versions are stale. */
async function refreshTopics(client: QueryClient, categoryId: number): Promise<void> {
  void client.invalidateQueries({ queryKey: ["topic-stats", categoryId] });
  void client.invalidateQueries({ queryKey: ["topic-versions"] });
  // An interpretation asked for takes the topic's misses off the attention items.
  void client.invalidateQueries({ queryKey: ["attention"] });
  await client.invalidateQueries({ queryKey: ["topics", categoryId] });
}

/**
 * The topic's web search by the model is cut to once a day, because it kept finding nothing new; the user can put
 * it back to every run. The note goes away once the list of topics is read again.
 */
function LlmSearchReduced({ topicId }: { topicId: number }) {
  const toast = useToast();
  const restore = useRestoreLlmSearch(() => toast({ message: "LLM検索を元に戻せませんでした。もう一度試してください。" }));
  return (
    <div className="flex flex-wrap items-center gap-sm">
      <p className="type-label-sm text-on-surface-muted">新しい候補が続けて見つからないため、1日1回に減らしています。</p>
      <Button onClick={() => restore.mutate(topicId)} disabled={restore.isPending}>
        元に戻す
      </Button>
    </div>
  );
}

function TopicEditor({
  topic,
  canSearch,
  focusText = false,
  onClose,
  onRestored,
  afterRemoval,
}: {
  topic: Topic;
  canSearch: boolean;
  /** Puts the focus in the text when the editor opens: when a link to the topic opened it. */
  focusText?: boolean;
  onClose: () => void;
  /** The topic went back to a version: the editor is to start again from the values the server answered. */
  onRestored: (topic: Topic) => void;
  /** Where the focus goes once the topic is deleted and its row, with the button that asked, is gone. */
  afterRemoval: () => HTMLElement | null;
}) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const warningId = useId();
  const initial = {
    text: topic.text,
    enabled: topic.enabled,
    feeds: topic.sources.feeds.join("\n"),
    newsSearch: topic.sources.newsSearch,
    llmSearch: topic.sources.llmSearch,
    queries: topic.queries.join("\n"),
    language: topic.search?.language ?? "",
    region: topic.search?.region ?? "",
  };
  const [form, setForm] = useState(initial);
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const [closing, setClosing] = useState(false);
  // Saving and deleting the topic: one waits for its answer before either can be sent again.
  const [pending, run] = usePending();
  const removed = useRef(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  useUnsaved(`トピック『${topic.text}』の編集`, dirty);
  const text = (name: "text" | "feeds" | "queries" | "language" | "region") => (event: { target: { value: string } }) => {
    setForm({ ...form, [name]: event.target.value });
    setProblems((shown) => ({ ...shown, [name]: undefined }));
  };
  // 閉じる reads like "save and close" to some, so changes are only dropped once the user says so.
  const close = () => (dirty ? setClosing(true) : onClose());
  const searchOf = (): SearchLocale | null =>
    form.language.trim() || form.region.trim() ? { language: form.language.trim(), region: form.region.trim() } : null;
  const trial = useTopicTrial(topic.id);
  // Tries the text and search locale being edited. Nothing is saved, so the changes stay unsaved.
  const tryText = () => {
    const found = problemsOf({
      text: checkText(form.text, { label: TOPIC_TEXT.label, max: TOPIC_TEXT_MAX_CHARS }),
      language: form.region.trim() && !form.language.trim() ? describeProblem({ code: "required" }, TOPIC_LANGUAGE) : null,
      region: form.language.trim() && !form.region.trim() ? describeProblem({ code: "required" }, TOPIC_REGION) : null,
    });
    setProblems(found ?? {});
    if (found !== null) return;
    setError(null);
    void trial.start({ text: form.text, search: searchOf() }, setError);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(save);
  };

  async function save() {
    const found = problemsOf({
      text: checkText(form.text, { label: TOPIC_TEXT.label, max: TOPIC_TEXT_MAX_CHARS }),
      feeds: feedsProblem(linesOf(form.feeds)),
      queries: queriesProblem(linesOf(form.queries)),
      // A search locale has both a language and a region, or neither.
      language: form.region.trim() && !form.language.trim() ? describeProblem({ code: "required" }, TOPIC_LANGUAGE) : null,
      region: form.language.trim() && !form.region.trim() ? describeProblem({ code: "required" }, TOPIC_REGION) : null,
    });
    setProblems(found ?? {});
    if (found !== null) return;
    // Only what the user changed is sent: sending the sources marks them as chosen by the user for good.
    const patch: TopicUpdate = {};
    if (form.text !== initial.text) patch.text = form.text;
    if (form.enabled !== initial.enabled) patch.enabled = form.enabled;
    if (form.feeds !== initial.feeds || form.newsSearch !== initial.newsSearch || form.llmSearch !== initial.llmSearch) {
      patch.sources = { feeds: linesOf(form.feeds), newsSearch: form.newsSearch, llmSearch: form.llmSearch };
    }
    if (form.queries !== initial.queries) patch.queries = linesOf(form.queries);
    if (form.language !== initial.language || form.region !== initial.region) patch.search = searchOf();
    try {
      await api.updateTopic(topic.id, patch);
      await refreshTopics(client, topic.categoryId);
      toast({ message: "トピックを保存しました" });
      onClose();
    } catch (caught) {
      setError(caught);
    }
  }

  async function remove() {
    try {
      await api.deleteTopic(topic.id);
      removed.current = true;
      await refreshTopics(client, topic.categoryId);
      toast({ message: "トピックを削除しました" });
    } catch (caught) {
      setConfirming(false);
      setError(caught);
    }
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-md pt-sm">
      <Field
        label={TOPIC_TEXT.label}
        multiline
        autoFocus={focusText}
        value={form.text}
        onChange={text("text")}
        error={problems.text ?? fieldMessage(error, "text", TOPIC_TEXT)}
      />
      <Checkbox label="有効" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} />
      <Field
        label={TOPIC_FEEDS.label}
        multiline
        rows={3}
        value={form.feeds}
        onChange={text("feeds")}
        error={problems.feeds ?? fieldMessage(error, "sources.feeds", TOPIC_FEEDS)}
        hint="RSSまたはAtomのURLを、1行に1つ書きます。"
      />
      <div className="flex flex-col gap-xs">
        <Checkbox label="ニュース検索" checked={form.newsSearch} onChange={(event) => setForm({ ...form, newsSearch: event.target.checked })} />
        <Checkbox
          label="LLM検索"
          checked={form.llmSearch}
          aria-describedby={canSearch ? undefined : warningId}
          onChange={(event) => setForm({ ...form, llmSearch: event.target.checked })}
        />
        {canSearch ? null : (
          <p id={warningId} className="type-label-sm text-warning">
            検索のタスクに割り当てたプロバイダーが検索できないため、いまの設定では使われません。
          </p>
        )}
        {topic.llmSearchReduced ? <LlmSearchReduced topicId={topic.id} /> : null}
      </div>
      <Field
        label={TOPIC_QUERIES.label}
        multiline
        rows={3}
        value={form.queries}
        onChange={text("queries")}
        error={problems.queries ?? fieldMessage(error, "queries", TOPIC_QUERIES)}
        hint="ニュース検索に使う語を、1行に1つ書きます。文章を変えると、次の実行で作り直されます。"
      />
      <div className="grid grid-cols-2 gap-md">
        <Field
          label={TOPIC_LANGUAGE.label}
          value={form.language}
          onChange={text("language")}
          error={problems.language ?? fieldMessage(error, "search.language", TOPIC_LANGUAGE)}
          hint="空なら全体設定に従います。"
        />
        <Field
          label={TOPIC_REGION.label}
          value={form.region}
          onChange={text("region")}
          error={problems.region ?? fieldMessage(error, "search.region", TOPIC_REGION)}
        />
      </div>
      {generalError(error)}
      <div className="flex flex-wrap gap-sm">
        <Button type="submit" variant="primary" disabled={pending}>
          保存する
        </Button>
        <Button onClick={tryText} disabled={trial.running}>
          試す
        </Button>
        <Button onClick={close}>閉じる</Button>
        <Button onClick={() => setConfirming(true)}>トピックを削除</Button>
      </div>
      <p className="type-label-sm text-on-surface-muted">
        「試す」は、編集中の文章で保存してある候補を判定し直し、結論の入れ替わる候補を示します。何も保存せず、LLMを約3回呼びます。
      </p>
      <TopicTrialResults trial={trial} />
      <TopicRewrite
        topicId={topic.id}
        dirty={dirty}
        onUse={(proposed) => {
          setForm({ ...form, text: proposed });
          setProblems((shown) => ({ ...shown, text: undefined }));
        }}
      />
      <TopicHistory topicId={topic.id} categoryId={topic.categoryId} dirty={dirty} onRestored={onRestored} />
      <ConfirmDialog
        open={closing}
        title="保存していない変更があります"
        onDismiss={() => setClosing(false)}
        actions={
          <>
            <Button onClick={onClose}>破棄して閉じる</Button>
            <Button variant="primary" onClick={() => setClosing(false)}>
              編集を続ける
            </Button>
          </>
        }
      >
        <p>このトピックに加えた変更は保存されません。</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming}
        title="トピックを削除しますか"
        onDismiss={() => setConfirming(false)}
        returnFocus={() => (removed.current ? afterRemoval() : null)}
        actions={
          <>
            <Button variant="danger" disabled={pending} onClick={() => void run(remove)}>
              削除する
            </Button>
            <Button onClick={() => setConfirming(false)}>やめる</Button>
          </>
        }
      >
        <p>このトピックでの収集を止めます。すでに作られた記事は残ります。</p>
      </ConfirmDialog>
    </form>
  );
}

/**
 * One topic. A link to `#topic-<id>` opens its editor with the focus in its text, both when the page opens with
 * that hash and on every later move to it, the same hash followed again included. A move to it while the editor is
 * open keeps what was typed and takes the focus to the text. The editor opened with the button takes the focus to
 * its first field too, and when the editor closes, the focus goes back to the button.
 */
function TopicItem({ topic, canSearch, afterRemoval }: { topic: Topic; canSearch: boolean; afterRemoval: () => HTMLElement | null }) {
  // Following the same link again keeps the hash but gives the move a new key.
  const { hash, key } = useLocation();
  const anchor = `topic-${topic.id}`;
  const targeted = hash === `#${anchor}`;
  const [editing, setEditing] = useState(targeted);
  const [focusText, setFocusText] = useState(targeted);
  const [seenKey, setSeenKey] = useState(key);
  if (key !== seenKey) {
    setSeenKey(key);
    if (targeted) {
      setEditing(true);
      setFocusText(true);
    }
  }
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!targeted) return;
    item.current?.scrollIntoView?.({ block: "start" });
    // An editor that was already open does not take the focus again by itself. The topic's text is its first
    // multiline field.
    item.current?.querySelector("textarea")?.focus();
  }, [targeted, key]);
  // Going back to a version gives the topic new values; the editor starts again from them. The list of topics
  // catches up a moment later, so the editor takes them from the server's answer until it closes.
  const [restored, setRestored] = useState<Topic | null>(null);
  const close = () => {
    setEditing(false);
    setFocusText(false);
    setRestored(null);
  };
  const focus = useInlineEditFocus(editing);
  const sources = [
    topic.sources.feeds.length > 0 ? `フィード ${topic.sources.feeds.length}` : null,
    topic.sources.newsSearch ? "ニュース検索" : null,
    topic.sources.llmSearch ? "LLM検索" : null,
  ].filter(Boolean);
  return (
    <li ref={item} id={anchor} className="flex flex-col gap-xs border-b border-outline py-md">
      <div className="flex items-start justify-between gap-md">
        <p className={`min-w-0 break-words ${topic.enabled ? "type-label-md" : "type-body-md text-on-surface-muted"}`}>{topic.text}</p>
        {editing ? null : (
          <Button ref={focus.opener} aria-label={`${topic.text} を編集`} onClick={() => setEditing(true)}>
            編集
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-md gap-y-xs type-label-sm text-on-surface-muted">
        {topic.enabled ? null : <Badge>無効</Badge>}
        {sources.length > 0 ? sources.map((source) => <span key={source}>{source}</span>) : <span>取得元は未設定</span>}
      </div>
      {topic.interpreted ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-md gap-y-xs type-label-sm">
          <dt className="text-on-surface-muted">検索語</dt>
          <dd className="break-words">{topic.queries.join(" / ")}</dd>
          <dt className="text-on-surface-muted">判定基準</dt>
          <dd className="break-words">{topic.criteria}</dd>
        </dl>
      ) : (
        <p className="type-label-sm text-on-surface-muted">次の実行で解釈されます。検索語と判定基準は、そのとき作られます。</p>
      )}
      <TopicMisses topic={topic} />
      {editing ? (
        <div ref={focus.region}>
          <TopicEditor
            key={restored ? `restored:${restored.id}:${JSON.stringify(restored)}` : "topic"}
            topic={restored ?? topic}
            canSearch={canSearch}
            focusText={focusText}
            onClose={close}
            onRestored={(next) => {
              // The button that went back is gone with the old editor; the focus goes to the restored text.
              setFocusText(true);
              setRestored(next);
            }}
            afterRemoval={afterRemoval}
          />
        </div>
      ) : null}
    </li>
  );
}

/**
 * The misses the next interpretation of the topic reads, newest first, with a link to each article still stored.
 * Those the criteria already know, marked before the last interpretation, say so.
 */
function TopicMissList({ topic, id }: { topic: Topic; id: string }) {
  const misses = useTopicMisses(topic.id, true);
  const timeZone = useTimeZone();
  if (misses.isPending) return <Loading />;
  if (misses.isError) return <ErrorNotice error={misses.error} onRetry={() => void misses.refetch()} />;
  return (
    <ul id={id} aria-label={`${topic.text} の外れの記事`} className="flex flex-col gap-xs type-label-sm">
      {misses.data.items.map((miss) => (
        <li key={miss.id} className="flex flex-wrap items-baseline gap-x-md">
          {miss.articleId !== null ? (
            <Link to={`/all/${miss.articleId}`} className="min-w-0 break-words text-primary underline underline-offset-4">
              {miss.title}
            </Link>
          ) : (
            <span className="min-w-0 break-words">{miss.title}</span>
          )}
          <span className="text-on-surface-muted">
            {formatDate(miss.markedAt, timeZone)}
            {miss.sinceInterpretation ? "" : "・判定基準に反映済み"}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * How many articles of the topic were marked as misses after its last interpretation, which ones, and a way to
 * interpret it again so that the criteria leave such articles out. Nothing while there are none.
 */
function TopicMisses({ topic }: { topic: Topic }) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const [listed, setListed] = useState(false);
  const listId = useId();
  const count = topic.missesSinceInterpretation;
  if (count === 0) return null;

  async function interpret() {
    setSending(true);
    try {
      await api.interpretTopic(topic.id);
      await refreshTopics(client, topic.categoryId);
      toast({ message: "次の実行で解釈し直します。" });
    } catch {
      toast({ message: "解釈し直す予定を入れられませんでした。もう一度試してください。" });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col gap-xs">
      <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
        <p className="type-label-sm text-on-surface-muted">
          {topic.interpreted
            ? `前の解釈のあとに、外れの印を付けた記事が${count}件あります。解釈し直すと、判定基準に反映されます。`
            : `外れの印を付けた記事が${count}件あります。次の解釈で、判定基準に反映されます。`}
        </p>
        {topic.interpreted ? (
          <Button disabled={sending} onClick={() => void interpret()}>
            解釈し直す
          </Button>
        ) : null}
        <Button variant="quiet" aria-expanded={listed} aria-controls={listed ? listId : undefined} onClick={() => setListed(!listed)}>
          {listed ? "外れの記事を隠す" : "外れの記事を見る"}
        </Button>
      </div>
      {listed ? <TopicMissList topic={topic} id={listId} /> : null}
    </div>
  );
}

function Topics({ category }: { category: Category }) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const topics = useTopics(category.id);
  const providers = useProviders().data;
  const canSearch = providers ? (providers.providers.find((provider) => provider.name === providers.tasks.search)?.webSearch ?? false) : true;
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [adding, run] = usePending();
  useUnsaved("新しいトピック", text.trim() !== "");
  const heading = useRef<HTMLHeadingElement>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(add);
  };

  async function add() {
    const found = checkText(text, { label: NEW_TOPIC.label, max: TOPIC_TEXT_MAX_CHARS });
    setProblem(found);
    if (found !== null) return;
    try {
      await api.createTopic(category.id, { text });
      setText("");
      setError(null);
      await refreshTopics(client, category.id);
      toast({ message: "追加しました。次の実行で解釈されます。" });
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <section id="topics" aria-label="トピック" className={SECTION}>
      <h2 ref={heading} tabIndex={-1} className="type-headline-md">
        トピック
      </h2>
      <p className="max-w-measure type-body-md text-on-surface-muted">
        追いたい話題を、キーワードか文章で書きます。何を拾い、何を除くかを文章で書くほど、外れが減ります。
      </p>
      {topics.isError ? <ErrorNotice error={topics.error} onRetry={() => void topics.refetch()} /> : null}
      {topics.data?.length === 0 ? <p className="type-body-md text-on-surface-muted">トピックはまだありません。</p> : null}
      <ul className="max-w-measure">{topics.data?.map((topic) => <TopicItem key={topic.id} topic={topic} canSearch={canSearch} afterRemoval={() => heading.current} />)}</ul>
      <form noValidate onSubmit={submit} className="flex max-w-measure flex-col gap-sm">
        <Field
          label={NEW_TOPIC.label}
          multiline
          rows={2}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setProblem(null);
          }}
          error={problem ?? fieldMessage(error, "text", NEW_TOPIC)}
        />
        {generalError(error)}
        <div>
          <Button type="submit" variant="primary" disabled={adding || text.trim().length === 0}>
            トピックを追加
          </Button>
        </div>
      </form>
    </section>
  );
}

// ---- running and deleting ----------------------------------------------------------------------

function RunNow({ category }: { category: Category }) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const runs = useRuns(category.id);
  const active = runs.data?.some((run) => run.status === "queued" || run.status === "running") ?? false;

  async function run() {
    try {
      await api.runCategory(category.id);
    } catch (error) {
      toast({
        message: error instanceof ApiError && error.kind === "conflict" ? "このカテゴリはすでに実行中です。" : "実行を始められませんでした。",
      });
    }
    await client.invalidateQueries({ queryKey: ["runs"] });
  }

  return (
    <section id="run" aria-label="実行" className={SECTION}>
      <h2 className="type-headline-md">実行</h2>
      <div className="flex flex-wrap items-center gap-md">
        <Button onClick={() => void run()} disabled={active}>
          いま実行
        </Button>
        {active ? <span className="type-body-md">実行中です。終わると記事が一覧に並びます。</span> : null}
        <Link to={`/runs?category=${category.id}`} className="tap type-body-md text-primary underline underline-offset-4">
          このカテゴリの実行履歴
        </Link>
      </div>
      {runs.isError ? <ErrorNotice error={runs.error} onRetry={() => void runs.refetch()} /> : null}
      {runs.data ? <LatestRun run={runs.data[0]} /> : null}
    </section>
  );
}

/** The latest run of the category, whatever started it, as the run history writes it, with a link to its details. */
function LatestRun({ run }: { run: Run | undefined }) {
  const timeZone = useTimeZone();
  if (!run) return <p className="type-body-md text-on-surface-muted">まだ実行していません。</p>;
  const tone = run.status === "failed" ? "text-error" : run.status === "partial" || run.status === "stopped_by_limit" ? "text-warning" : "";
  return (
    <p className="flex flex-wrap items-baseline gap-x-md gap-y-xs type-body-md">
      <span className="text-on-surface-muted">直近の実行</span>
      <Link to={`/runs/${run.id}`} className="tap tabular-nums text-primary underline underline-offset-4">
        {formatFull(run.startedAt ?? run.queuedAt, timeZone)}
      </Link>
      <span>{TRIGGER_LABEL[run.trigger]}</span>
      <span className={tone}>{STATUS_LABEL[run.status]}</span>
      <span className="tabular-nums">
        作成 {run.articlesCreated}件・更新 {run.articlesUpdated}件
      </span>
    </p>
  );
}

function DeleteCategory({ category }: { category: Category }) {
  const { api } = useApp();
  const leave = useUnsavedLeaving();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  // Deleting and disabling: while either waits for its answer, neither can be sent.
  const [pending, run] = usePending();
  const topicCount = useTopics(category.id).data?.length;
  // Only generated articles go with the category; the articles of its feeds stay.
  const articleCount = useCounts().data?.categories.find((entry) => entry.categoryId === category.id)?.generatedTotal;
  const feedCount = useFeeds().data?.filter((feed) => feed.categoryId === category.id).length ?? 0;

  async function refreshLists() {
    await client.invalidateQueries({ queryKey: ["categories"] });
    void client.invalidateQueries({ queryKey: ["counts"] });
    void client.invalidateQueries({ queryKey: ["articles"] });
    void client.invalidateQueries({ queryKey: ["feeds"] });
    void client.invalidateQueries({ queryKey: ["filters"] });
    void client.invalidateQueries({ queryKey: ["rules"] });
    // The annotations of the generated articles go with them.
    void client.invalidateQueries({ queryKey: ["annotations"] });
  }
  async function remove() {
    try {
      await api.deleteCategory(category.id);
      // What was being edited is gone with the category, so there is nothing left to ask about.
      leave();
      await refreshLists();
      toast({ message: "カテゴリを削除しました" });
      void navigate("/settings");
    } catch {
      setOpen(false);
      toast({ message: "削除できませんでした。もう一度試してください。" });
    }
  }
  async function disable() {
    try {
      await api.updateCategory(category.id, { enabled: false });
      await refreshLists();
      toast({ message: "カテゴリを無効にしました" });
    } catch {
      toast({ message: "無効にできませんでした。もう一度試してください。" });
    }
    setOpen(false);
  }

  return (
    <section id="delete" aria-label="削除" className={SECTION}>
      <h2 className="type-headline-md">削除</h2>
      <div>
        <Button onClick={() => setOpen(true)}>カテゴリを削除</Button>
      </div>
      <ConfirmDialog
        open={open}
        title="カテゴリを削除しますか"
        onDismiss={() => setOpen(false)}
        actions={
          <>
            <Button variant="danger" disabled={pending} onClick={() => void run(remove)}>
              削除する
            </Button>
            <Button disabled={pending} onClick={() => void run(disable)}>
              無効にする
            </Button>
            <Button onClick={() => setOpen(false)}>やめる</Button>
          </>
        }
      >
        <p>
          「{category.name}」と、トピック{topicCount ?? "…"}件と記事{articleCount ?? "…"}件が消えます。実行履歴も消え、元に戻せません。
        </p>
        {feedCount > 0 ? <p>購読フィード{feedCount}件は消えず、「未分類」へ移ります。その配信記事も残ります。</p> : null}
        <ScopedFiltersNote target={{ categoryId: category.id }} />
        <ScopedRulesNote target={{ categoryId: category.id }} />
        <p>記事を残したまま収集だけを止めるには、無効にしてください。</p>
      </ConfirmDialog>
    </section>
  );
}

// ---- page --------------------------------------------------------------------------------------

/** The sections of the page, in their order, as the links under the heading name them. */
const SECTIONS = [
  { id: "settings", name: "カテゴリの設定" },
  { id: "topics", name: "トピック" },
  { id: "topic-stats", name: "トピックの成績" },
  { id: "run", name: "実行" },
  { id: "delete", name: "削除" },
] as const;

/** Links to every section, like those of the settings page: they wrap when the width runs out and scroll away. */
function SectionLinks({ categoryId }: { categoryId: number }) {
  return (
    <nav aria-label="カテゴリの区画">
      <ul className="flex flex-wrap gap-x-lg gap-y-xs type-body-md">
        {SECTIONS.map((section) => (
          <li key={section.id}>
            <Link to={`/settings/categories/${categoryId}#${section.id}`} className="tap text-primary underline underline-offset-4">
              {section.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Scrolls to the section the address names. The topics and their stats grow the page when they are in, which moves
 * the sections below them, so it waits for both, a failure counting as being in.
 */
function ScrollToSection({ categoryId }: { categoryId: number }) {
  const topics = useTopics(categoryId);
  const stats = useTopicStats(categoryId);
  useScrollToHash(!topics.isPending && !stats.isPending);
  return null;
}

/** One category: its settings, its topics and their stats, running it now, and deleting it. */
export function CategoryPage() {
  const params = useParams();
  const categories = useCategories();
  const category = categories.data?.find((entry) => String(entry.id) === params.categoryId);

  if (categories.isError) return <ErrorNotice error={categories.error} onRetry={() => void categories.refetch()} />;
  if (!categories.data) return <Loading />;
  if (!category) {
    return (
      <div className="flex flex-col items-start gap-md p-xl type-body-md">
        <p>このカテゴリはありません。削除された可能性があります。</p>
        <Link to="/settings" className="text-primary underline underline-offset-4">
          設定へ戻る
        </Link>
      </div>
    );
  }

  return (
    <UnsavedGuard>
      <div className="h-full overflow-y-auto bg-surface">
        <header className="flex flex-col gap-xs border-b border-outline px-lg py-md md:px-2xl">
          <Link to="/settings" className="tap type-label-sm text-primary underline underline-offset-4">
            設定へ戻る
          </Link>
          <h1 className="type-headline-md">{category.name}</h1>
          {/* Disabled or not: the articles of a disabled category stay, and this is the way to them. */}
          <Link to={`/c/${category.slug}`} className="tap self-start type-label-sm text-primary underline underline-offset-4">
            {category.kind === "event" ? "イベントの一覧" : "記事の一覧"}
          </Link>
          <SectionLinks categoryId={category.id} />
        </header>
        <ScrollToSection categoryId={category.id} />
        <section id="settings" aria-label="カテゴリの設定" className={SECTION}>
          <CategoryForm key={`${category.id}:${JSON.stringify(category)}`} category={category} />
          <CategoryHistory categoryId={category.id} />
        </section>
        <Topics category={category} />
        <TopicStatsSection category={category} />
        <SiteStatsSection category={category} />
        <RunNow category={category} />
        <DeleteCategory category={category} />
      </div>
    </UnsavedGuard>
  );
}
