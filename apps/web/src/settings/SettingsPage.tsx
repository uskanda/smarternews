import {
  CATEGORY_NAME_MAX_CHARS,
  READER_INFO_MAX_CHARS,
  SCHEDULE_MAX_TIMES,
  STALE_FEED_DAYS_MAX,
  type Category,
  type DefaultSort,
  type Settings,
} from "@smarternews/core/api";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import {
  ApiError,
  checkRequired,
  checkText,
  checkTimes,
  checkWholeNumber,
  DEFAULT_SORT_OPTIONS,
  fieldMessage,
  settingsFileProblem,
  SORT_LABELS,
} from "@smarternews/client";
import { useCategories, useSettings, useTopics } from "../api/queries.ts";
import { useApp } from "../app/context.ts";
import { saveBlob } from "../lib/download.ts";
import { usePending } from "../lib/pending.ts";
import { useToast } from "../shell/toast.tsx";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { Badge, Button, Checkbox, ErrorNotice, Field, Loading, messageFor } from "../ui/controls.tsx";
import { useScrollToHash } from "../ui/useScrollToHash.ts";
import { LANGUAGE_FORMAT_HINT, problemsOf, REGION_FORMAT_HINT, TIME_FORMAT_HINT, type Problems } from "./checks.ts";
import { SECTION, SettingsHeader } from "./layout.tsx";
import { UnsavedGuard, useUnsaved, useUnsavedLeaving } from "../ui/unsaved.tsx";

export const KIND_LABEL = { news: "ニュース", event: "イベント" } as const;

/** The times written in a field, separated by commas, 、 or spaces. */
function timesOf(text: string): string[] {
  return text.split(/[\s,、]+/).filter((time) => time.length > 0);
}

function CategoryRow({ category }: { category: Category }) {
  const topics = useTopics(category.id).data;
  return (
    <li className="flex flex-wrap items-baseline gap-x-lg gap-y-xs border-b border-outline py-sm type-body-md">
      <Link to={`/settings/categories/${category.id}`} className="tap type-label-md text-primary underline underline-offset-4">
        {category.name}
      </Link>
      <span className="text-on-surface-muted">{KIND_LABEL[category.kind]}</span>
      <span className="tabular-nums text-on-surface-muted">{category.schedule.join(", ")}</span>
      <span className="text-on-surface-muted">トピック {topics?.length ?? "…"}</span>
      {category.enabled ? null : <Badge>無効</Badge>}
    </li>
  );
}

function Categories() {
  const { api } = useApp();
  const categories = useCategories();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"news" | "event">("news");
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const leave = useUnsavedLeaving();
  const [adding, run] = usePending();
  useUnsaved("新しいカテゴリの名前", name.trim() !== "");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(add);
  };

  async function add() {
    const found = checkText(name, { label: "カテゴリの名前", max: CATEGORY_NAME_MAX_CHARS });
    setProblem(found);
    if (found !== null) return;
    try {
      const created = await api.createCategory({ name, kind });
      await client.invalidateQueries({ queryKey: ["categories"] });
      void client.invalidateQueries({ queryKey: ["counts"] });
      // The name is saved now, in the category this opens.
      leave();
      void navigate(`/settings/categories/${created.id}`);
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <section id="categories" aria-label="カテゴリ" className={SECTION}>
      <h2 tabIndex={-1} className="type-headline-md">カテゴリ</h2>
      {categories.isError ? <ErrorNotice error={categories.error} onRetry={() => void categories.refetch()} /> : null}
      {categories.data?.length === 0 ? (
        <p className="type-body-md text-on-surface-muted">カテゴリはまだありません。下の欄から追加してください。</p>
      ) : null}
      <ul className="max-w-measure">{categories.data?.map((category) => <CategoryRow key={category.id} category={category} />)}</ul>
      <form noValidate onSubmit={submit} className="flex max-w-measure flex-col gap-md">
        <Field
          label="カテゴリの名前"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setProblem(null);
          }}
          error={problem ?? fieldMessage(error, "name", "カテゴリの名前")}
        />
        <fieldset className="flex flex-wrap gap-lg type-body-md">
          <legend className="pb-xs type-label-md">種別</legend>
          {(["news", "event"] as const).map((value) => (
            <label key={value} className="inline-flex cursor-pointer items-center gap-xs">
              <input type="radio" name="kind" className="accent-primary" checked={kind === value} onChange={() => setKind(value)} />
              {KIND_LABEL[value]}
            </label>
          ))}
        </fieldset>
        <p className="type-label-sm text-on-surface-muted">
          ニュースは直近に公開されたページを、イベントはこれから開催される催しを集めます。種別はあとから変えられません。
        </p>
        {error && !(error instanceof ApiError && error.kind === "invalid") ? <ErrorNotice error={error} /> : null}
        <div>
          <Button type="submit" disabled={adding || name.trim().length === 0}>
            カテゴリを追加
          </Button>
        </div>
      </form>
    </section>
  );
}

function ReaderInfo({ settings }: { settings: Settings }) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState(settings.readerInfo);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saving, run] = usePending();
  // A settings file or another device may change the value: show it rather than save the old one over it.
  const [shown, setShown] = useState(settings.readerInfo);
  if (shown !== settings.readerInfo) {
    setShown(settings.readerInfo);
    setText(settings.readerInfo);
    setProblem(null);
    setError(null);
  }
  useUnsaved("読み手情報", text !== settings.readerInfo);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(save);
  };

  async function save() {
    const found = checkText(text, { label: "読み手情報", max: READER_INFO_MAX_CHARS, required: false });
    setProblem(found);
    if (found !== null) return;
    try {
      client.setQueryData(["settings"], await api.updateSettings({ readerInfo: text }));
      setError(null);
      toast({ message: "読み手情報を保存しました" });
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <section id="reader" aria-label="読み手情報" className={SECTION}>
      <h2 tabIndex={-1} className="type-headline-md">読み手情報</h2>
      <form noValidate onSubmit={submit} className="flex max-w-measure flex-col gap-md">
        <Field
          label="読み手情報"
          multiline
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setProblem(null);
          }}
          error={problem ?? fieldMessage(error, "readerInfo", "読み手情報")}
          hint="記事を読む人の仕事や関心を書きます。次の実行から、関連と重要度の判定に使われます。空にすると、記事に読み手への影響は付きません。"
        />
        {error && !(error instanceof ApiError && error.kind === "invalid") ? <ErrorNotice error={error} /> : null}
        <div>
          <Button type="submit" disabled={saving}>
            保存する
          </Button>
        </div>
      </form>
    </section>
  );
}

function globalForm(settings: Settings) {
  return {
    outputLanguage: settings.outputLanguage,
    timeZone: settings.timeZone,
    language: settings.search.language,
    region: settings.search.region,
    digestSchedule: settings.digestSchedule.join(", "),
  };
}

/** The values the global settings show, as one string to compare. */
function globalValues(settings: Settings): string {
  return JSON.stringify([
    settings.outputLanguage,
    settings.timeZone,
    settings.search.language,
    settings.search.region,
    settings.digestSchedule,
    settings.defaultSort,
    settings.advanceAfterMarkAll,
    settings.removeDuplicates,
    settings.staleFeedDays,
  ]);
}

function GlobalSettings({ settings }: { settings: Settings }) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState(() => globalForm(settings));
  const [advance, setAdvance] = useState(settings.advanceAfterMarkAll);
  const [defaultSort, setDefaultSort] = useState<DefaultSort>(settings.defaultSort);
  const sortId = useId();
  const [removeDuplicates, setRemoveDuplicates] = useState(settings.removeDuplicates);
  const duplicatesHint = useId();
  const [staleDays, setStaleDays] = useState(String(settings.staleFeedDays));
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<unknown>(null);
  const [saving, run] = usePending();
  // A settings file, another device or this form's own save may change the values: show them rather than
  // save the old ones over them.
  const [shown, setShown] = useState(() => globalValues(settings));
  if (shown !== globalValues(settings)) {
    setShown(globalValues(settings));
    setForm(globalForm(settings));
    setAdvance(settings.advanceAfterMarkAll);
    setDefaultSort(settings.defaultSort);
    setRemoveDuplicates(settings.removeDuplicates);
    setStaleDays(String(settings.staleFeedDays));
    setProblems({});
    setError(null);
  }
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => {
    setForm({ ...form, [name]: event.target.value });
    setProblems((shown) => ({ ...shown, [name]: undefined }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(save);
  };
  // Compared the way they are saved, so that nothing is left to ask about once they are.
  useUnsaved(
    "全体設定",
    form.outputLanguage.trim() !== settings.outputLanguage ||
      form.timeZone.trim() !== settings.timeZone ||
      form.language.trim() !== settings.search.language ||
      form.region.trim() !== settings.search.region ||
      timesOf(form.digestSchedule).join(",") !== settings.digestSchedule.join(",") ||
      advance !== settings.advanceAfterMarkAll ||
      defaultSort !== settings.defaultSort ||
      removeDuplicates !== settings.removeDuplicates ||
      staleDays.trim() !== String(settings.staleFeedDays),
  );

  async function save() {
    const stale = checkWholeNumber(staleDays, { label: "更新が止まったとみなす日数", min: 1, max: STALE_FEED_DAYS_MAX });
    const digestTimes = checkTimes(form.digestSchedule, { label: "ダイジェストを作る時刻", max: SCHEDULE_MAX_TIMES, formatHint: TIME_FORMAT_HINT });
    const found = problemsOf({
      outputLanguage: checkRequired(form.outputLanguage, "出力言語"),
      timeZone: checkRequired(form.timeZone, "タイムゾーン"),
      language: checkRequired(form.language, "ニュース検索の言語"),
      region: checkRequired(form.region, "ニュース検索の地域"),
      digestSchedule: digestTimes.ok ? null : digestTimes.message,
      staleDays: stale.ok ? null : stale.message,
    });
    setProblems(found ?? {});
    if (found !== null || !stale.ok || !digestTimes.ok) return;
    try {
      const saved = await api.updateSettings({
        outputLanguage: form.outputLanguage.trim(),
        timeZone: form.timeZone.trim(),
        search: { language: form.language.trim(), region: form.region.trim() },
        advanceAfterMarkAll: advance,
        removeDuplicates,
        staleFeedDays: stale.value,
        digestSchedule: digestTimes.value,
        defaultSort,
      });
      client.setQueryData(["settings"], saved);
      // The lists that keep no order of their own follow the default order at once.
      void client.invalidateQueries({ queryKey: ["list-views"] });
      // The server puts the times in order and drops the same time given twice. When that leaves the stored
      // values as they were, nothing above replaces the field, so it is put in that order here.
      setForm((shown) => ({ ...shown, digestSchedule: saved.digestSchedule.join(", ") }));
      // Which feeds are stale follows the days at once.
      void client.invalidateQueries({ queryKey: ["feeds"] });
      setError(null);
      toast({ message: "全体設定を保存しました" });
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <section id="global" aria-label="全体設定" className={SECTION}>
      <h2 tabIndex={-1} className="type-headline-md">全体設定</h2>
      <form noValidate onSubmit={submit} className="grid max-w-measure grid-cols-1 gap-md sm:grid-cols-2">
        <Field
          label="出力言語"
          value={form.outputLanguage}
          onChange={set("outputLanguage")}
          error={problems.outputLanguage ?? fieldMessage(error, "outputLanguage", { label: "出力言語", formatHint: LANGUAGE_FORMAT_HINT })}
          hint="記事を書く言語。ja や en のように書きます。"
        />
        <Field
          label="タイムゾーン"
          value={form.timeZone}
          onChange={set("timeZone")}
          error={problems.timeZone ?? fieldMessage(error, "timeZone", "タイムゾーン")}
          hint="実行時刻と日時の表示の基準。Asia/Tokyo のように書きます。"
        />
        <Field
          label="ニュース検索の言語"
          value={form.language}
          onChange={set("language")}
          error={problems.language ?? fieldMessage(error, "search.language", { label: "ニュース検索の言語", formatHint: LANGUAGE_FORMAT_HINT })}
        />
        <Field
          label="ニュース検索の地域"
          value={form.region}
          onChange={set("region")}
          error={problems.region ?? fieldMessage(error, "search.region", { label: "ニュース検索の地域", formatHint: REGION_FORMAT_HINT })}
          hint="JP や US のように、大文字2文字で書きます。"
        />
        <div className="sm:col-span-2">
          <Field
            label="ダイジェストを作る時刻"
            value={form.digestSchedule}
            onChange={set("digestSchedule")}
            error={
              problems.digestSchedule ??
              fieldMessage(error, "digestSchedule", { label: "ダイジェストを作る時刻", formatHint: TIME_FORMAT_HINT })
            }
            hint="24時間表記の時刻を、コンマで区切って並べます。例は 07:00, 19:00。タイムゾーンの時刻で作ります。空にすると、時刻では作らず、ダイジェストの画面の「いま作る」でだけ作ります。"
          />
        </div>
        <div className="flex flex-col gap-xs sm:col-span-2">
          <label htmlFor={sortId} className="type-label-md">
            既定の並び順
          </label>
          <select
            id={sortId}
            value={defaultSort}
            aria-describedby={`${sortId}-hint`}
            onChange={(event) => setDefaultSort(event.target.value as DefaultSort)}
            className="w-fit rounded-md border border-outline-strong bg-surface px-sm py-xs type-body-md text-on-surface"
          >
            {DEFAULT_SORT_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {SORT_LABELS[option]}
              </option>
            ))}
          </select>
          <p id={`${sortId}-hint`} className="type-label-sm text-on-surface-muted">
            並び順を選んでいない一覧の並び順です。一覧のメニューでほかの並び順を選んだ一覧は、その並び順のままです。
          </p>
        </div>
        <div className="sm:col-span-2">
          <Checkbox
            label="「すべて既読にする」のあと、未読のある次の項目へ移る"
            checked={advance}
            onChange={(event) => setAdvance(event.target.checked)}
          />
        </div>
        <div className="flex flex-col gap-xs sm:col-span-2">
          <Checkbox
            label="ほかの購読フィードが先に配信した記事を、全体とカテゴリの一覧に出さない"
            checked={removeDuplicates}
            aria-describedby={duplicatesHint}
            onChange={(event) => setRemoveDuplicates(event.target.checked)}
          />
          <p id={duplicatesHint} className="type-label-sm text-on-surface-muted">
            7日以内に同じURLか同じタイトルで届いた記事を、先に届いた1件にまとめます。まとめた記事も、それぞれの購読フィードの一覧には出ます。
          </p>
        </div>
        <div className="sm:col-span-2">
          <Field
            label="更新が止まったとみなす日数"
            type="number"
            inputMode="numeric"
            min={1}
            max={STALE_FEED_DAYS_MAX}
            value={staleDays}
            onChange={(event) => {
              setStaleDays(event.target.value);
              setProblems((shown) => ({ ...shown, staleDays: undefined }));
            }}
            error={problems.staleDays ?? fieldMessage(error, "staleFeedDays", { label: "更新が止まったとみなす日数", min: 1, max: STALE_FEED_DAYS_MAX })}
            hint={`新しい記事がこの日数届いていない購読フィードに、購読フィードの一覧で印を付けます。取得は続けます。1から${STALE_FEED_DAYS_MAX}まで。`}
          />
        </div>
        {error && !(error instanceof ApiError && error.kind === "invalid") ? <ErrorNotice error={error} /> : null}
        <div className="sm:col-span-2">
          <Button type="submit" disabled={saving}>
            保存する
          </Button>
        </div>
      </form>
    </section>
  );
}

function SettingsFile() {
  const { api } = useApp();
  const client = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  // Loading goes on after the question closes; 読み込む stays held until the server answers.
  const [loading, run] = usePending();

  async function download() {
    try {
      saveBlob(new Blob([await api.exportSettings()], { type: "application/yaml" }), "smarternews-settings.yaml");
      setError(null);
    } catch (caught) {
      setError(caught);
    }
  }

  function ask(event: FormEvent) {
    event.preventDefault();
    if (file && !loading) setConfirming(true);
  }

  async function upload() {
    setConfirming(false);
    if (!file) return;
    setResult(null);
    try {
      const done = await api.importSettings(await file.text());
      setError(null);
      setResult(
        `カテゴリを${done.categoriesCreated}件作成、${done.categoriesUpdated}件更新。トピックを${done.topicsCreated}件作成、${done.topicsUpdated}件更新。` +
          `語のまとまりを${done.termGroupsCreated}件作成、語を${done.highlightTermsCreated}件追加。`,
      );
      for (const key of ["categories", "topics", "settings", "counts", "feeds", "filters", "rules", "articles", "term-groups", "list-views"]) void client.invalidateQueries({ queryKey: [key] });
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <section id="settings-file" aria-label="設定ファイル" className={SECTION}>
      <h2 tabIndex={-1} className="type-headline-md">設定ファイル</h2>
      <p className="max-w-measure type-body-md text-on-surface-muted">
        カテゴリ、トピック、購読フィード、フィルター、語の色付け、読み手情報、全体設定を1つのYAMLファイルにします。控えや、別のサーバーへの移行に使えます。
      </p>
      <div>
        <Button onClick={() => void download()}>書き出す</Button>
      </div>
      <form noValidate onSubmit={ask} className="flex max-w-measure flex-col gap-sm">
        <label className="flex flex-col gap-xs type-label-md">
          読み込む設定ファイル
          <input
            type="file"
            accept=".yaml,.yml,application/yaml,text/yaml"
            className="type-body-md"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <p className="type-label-sm text-on-surface-muted">
          識別名が一致するカテゴリ、文章が一致するトピック、URLが一致する購読フィードは更新し、ないものは作ります。ファイルに書かれていないカテゴリとトピックは消えません。購読フィードとフィルターも消えません。語の色付けは、名前が一致するまとまりの色を変え、ない語だけを足します。ファイルにないまとまりと語は消えません。以前のストップワードの形式のファイルも読み込め、各語は全体の隠すフィルターになります。カテゴリと購読フィードは、ファイルに書かれた順に並びます。
        </p>
        <div>
          <Button type="submit" disabled={loading || !file}>
            読み込む
          </Button>
        </div>
      </form>
      {result ? (
        <p role="status" className="type-body-md">
          {result}
        </p>
      ) : null}
      {error ? (
        <div role="alert" className="max-w-measure rounded-md border border-error px-lg py-sm type-body-md text-error">
          <p>{error instanceof ApiError && error.kind === "invalid" ? "設定ファイルの形式が合わないため、何も変更していません。" : messageFor(error)}</p>
          {error instanceof ApiError ? (
            <ul className="list-disc pl-lg">
              {error.fields.map((field) => (
                <li key={field.path} className="break-words">
                  {settingsFileProblem(field)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="設定ファイルを読み込みますか"
        onDismiss={() => setConfirming(false)}
        actions={
          <>
            <Button variant="primary" disabled={loading} onClick={() => void run(upload)}>
              読み込む
            </Button>
            <Button onClick={() => setConfirming(false)}>やめる</Button>
          </>
        }
      >
        <p className="break-all">ファイル：{file?.name}</p>
        <ul className="list-disc pl-lg">
          <li>一致するカテゴリ、トピック、購読フィードを更新します。</li>
          <li>ファイルにある読み手情報と全体設定を上書きします。</li>
        </ul>
        <p>読み込みは元に戻せません。先に「書き出す」で控えを取れます。</p>
      </ConfirmDialog>
    </section>
  );
}

/** The sections of the page, in their order, as the links at the top name them. */
const SECTIONS = [
  { id: "categories", name: "カテゴリ" },
  { id: "feeds", name: "購読フィード" },
  { id: "term-highlights", name: "語の色付け" },
  { id: "reader", name: "読み手情報" },
  { id: "global", name: "全体設定" },
  { id: "settings-file", name: "設定ファイル" },
] as const;

/** Where the sections that left this page are now, for the addresses kept from before the settings were split. */
const MOVED: Record<string, string> = {
  "#device": "/settings/device#device",
  "#connect": "/settings/device#connect",
  "#tokens": "/settings/device#tokens",
  "#providers": "/settings/operations#providers",
  "#usage": "/settings/operations#usage",
};

/** What decides the content that is read: categories, feeds, the reader, global settings, the settings file. */
export function SettingsPage() {
  const moved = MOVED[useLocation().hash];
  if (moved) return <Navigate to={moved} replace />;
  return (
    <UnsavedGuard>
      <SettingsSections />
    </UnsavedGuard>
  );
}

function SettingsSections() {
  const settings = useSettings();
  // The reader and the global settings appear only once the settings are in, so the page scrolls to the section
  // the address names after them.
  useScrollToHash(!settings.isPending);
  return (
    <div className="h-full overflow-y-auto bg-surface">
      <SettingsHeader path="/settings" sections={SECTIONS} />
      <Categories />
      <section id="feeds" aria-label="購読フィード" className={SECTION}>
        <h2 tabIndex={-1} className="type-headline-md">購読フィード</h2>
        <p className="max-w-measure type-body-md text-on-surface-muted">
          RSSやAtomのフィードを登録すると、配信された記事をそのまま読めます。読みたくない記事は、フィルターで隠せます。条件に合う新しい記事には、ルールでスター、既読、通知、要約を自動で行えます。
        </p>
        <ul className="flex flex-col gap-xs type-body-md">
          <li>
            <Link to="/settings/feeds" className="tap text-primary underline underline-offset-4">
              購読フィードを設定する
            </Link>
          </li>
          <li>
            <Link to="/settings/filters" className="tap text-primary underline underline-offset-4">
              フィルターを設定する
            </Link>
          </li>
          <li>
            <Link to="/settings/rules" className="tap text-primary underline underline-offset-4">
              ルールを設定する
            </Link>
          </li>
        </ul>
      </section>
      <section id="term-highlights" aria-label="語の色付け" className={SECTION}>
        <h2 tabIndex={-1} className="type-headline-md">語の色付け</h2>
        <p className="max-w-measure type-body-md text-on-surface-muted">
          登録した語を、生成記事と配信記事の両方の一覧と本文で色付けします。語はまとまりに分け、まとまりごとに色を選びます。色付けは記事を隠しません。
        </p>
        <div>
          <Link to="/settings/term-highlights" className="tap type-body-md text-primary underline underline-offset-4">
            語の色付けを設定する
          </Link>
        </div>
      </section>
      {settings.isError ? <ErrorNotice error={settings.error} onRetry={() => void settings.refetch()} /> : null}
      {settings.data ? (
        <>
          <ReaderInfo settings={settings.data} />
          <GlobalSettings settings={settings.data} />
        </>
      ) : settings.isPending ? (
        <Loading />
      ) : null}
      <SettingsFile />
    </div>
  );
}
