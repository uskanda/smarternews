import type { Digest, DigestRequestResult, DigestSummary, DigestTrigger } from "@smarternews/core/api";
import { ApiError, digestFailureLabel, formatFull } from "@smarternews/client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useDigest, useDigests, useSettings, useTimeZone } from "../api/queries.ts";
import { useApp } from "../app/context.ts";
import { useLayout } from "../lib/layout.ts";
import { useScrollMemory } from "../lib/scroll-memory.ts";
import { Button, ErrorNotice, Loading } from "../ui/controls.tsx";

const TRIGGER_LABEL: Record<DigestTrigger, string> = { schedule: "定時", "catch-up": "補完", manual: "手動", list: "一覧" };

/** Why asking for a digest now made none, in the app's words. */
const REFUSAL: Record<Exclude<DigestRequestResult["status"], "queued">, string> = {
  limit: "今日はこれ以上作れません。ダイジェストの1日の上限に達しました。",
  budget: "月の予算に達したため、作れません。",
  empty: "期間内に記事がないため、作りませんでした。",
};

/**
 * The digest the page shows when the path names none, and the path it was taken for. `following` is set while a
 * digest asked for on the page is being made; `building` is whether one was being made at the last look.
 */
interface Pin {
  named: number | null;
  id: number | null;
  following: boolean;
  building: boolean;
}

/** The id in the path, or null when the path names none. */
function idOf(param: string | undefined): number | null {
  return param && /^\d+$/.test(param) ? Number(param) : null;
}

function DigestList({ items, selected, timeZone }: { items: DigestSummary[]; selected: number | null; timeZone: string }) {
  return (
    <nav aria-label="過去のダイジェスト" className="flex flex-col gap-xs">
      <h2 className="px-sm type-label-sm text-on-surface-muted">過去のダイジェスト</h2>
      <ul className="flex flex-col gap-px">
        {items.map((item) => (
          <li key={item.id} className="flex">
            <Link
              to={`/digests/${item.id}`}
              aria-current={item.id === selected ? "page" : undefined}
              className={`tap flex min-w-0 flex-1 items-baseline justify-between gap-sm rounded-md px-sm py-xs type-body-md ${item.id === selected ? "bg-selected font-semibold" : ""}`}
            >
              <span className="tabular-nums">{formatFull(item.createdAt, timeZone)}</span>
              <span className="min-w-0 truncate type-label-sm text-on-surface-muted">
                {item.target === null ? TRIGGER_LABEL[item.trigger] : `${TRIGGER_LABEL[item.trigger]}・${item.target.label}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function DigestView({ digest, timeZone }: { digest: Digest; timeZone: string }) {
  const titles = new Map(digest.articles.map((article) => [article.id, article.title]));
  return (
    <section aria-label="ダイジェスト" className="mx-auto flex w-full max-w-measure-article flex-col gap-xl">
      <header className="flex flex-col gap-xs">
        <h2 className="type-headline-lg">{formatFull(digest.createdAt, timeZone)} のダイジェスト</h2>
        <p className="type-label-sm tabular-nums text-on-surface-muted">
          {digest.target === null
            ? `期間 ${formatFull(digest.periodStart, timeZone)} から ${formatFull(digest.periodEnd, timeZone)} まで`
            : `対象 ${digest.target.label}`}
          ・記事 {digest.articleCount}件
        </p>
      </header>
      <p className="whitespace-pre-line type-body-lg">{digest.executiveSummary}</p>
      {digest.sections.map((section) => (
        <section key={section.categoryId} aria-label={section.categoryName} className="flex flex-col gap-sm">
          <h3 className="type-headline-md">{section.categoryName}</h3>
          <ul className="flex list-disc flex-col gap-md pl-lg type-body-md">
            {section.lines.map((line, index) => {
              const sources = line.articleIds.filter((id) => titles.has(id));
              return (
                <li key={index}>
                  <p>{line.text}</p>
                  {sources.length > 0 ? (
                    <ul aria-label="根拠の記事" className="flex flex-col gap-xs pt-xs type-label-sm">
                      {sources.map((id) => (
                        <li key={id}>
                          <Link to={`/all/${id}`} className="tap text-primary underline underline-offset-4">
                            {titles.get(id)}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}

/** What is shown before the first digest: that there is none, and when one will be made. */
function NoDigest() {
  const schedule = useSettings().data?.digestSchedule;
  return (
    <div className="flex flex-col gap-xs type-body-md">
      <p>ダイジェストはまだありません。</p>
      {schedule === undefined ? null : schedule.length > 0 ? (
        <p className="text-on-surface-muted">毎日 {schedule.join("、")} に作ります。「いま作る」でも作れます。</p>
      ) : (
        <p className="text-on-surface-muted">時刻では作りません。「いま作る」で作ってください。作る時刻は設定の全体設定で決めます。</p>
      )}
    </div>
  );
}

/**
 * The button that asks for a digest now, and what came of asking. `onAsked` is called once the server makes the
 * digest asked for, or one already under way, which the page then shows when it is done. `fresh` is a digest made
 * since the one shown, which is linked to rather than shown in its place.
 */
function BuildNow({ building, following, fresh, onAsked }: { building: boolean; following: boolean; fresh: number | null; onAsked: () => void }) {
  const { api } = useApp();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [message, setMessage] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // What was said about a digest being made no longer holds once it is done.
  const [wasBuilding, setWasBuilding] = useState(building);
  if (building !== wasBuilding) {
    setWasBuilding(building);
    if (!building) setMessage(null);
  }

  async function build() {
    setAsking(true);
    setMessage(null);
    try {
      const result = await api.requestDigest();
      if (result.status === "queued") {
        // The new digest will be the latest one, which the page shows when no digest is named.
        onAsked();
        void navigate("/digests");
      } else {
        setMessage(REFUSAL[result.status]);
      }
    } catch (error) {
      const conflict = error instanceof ApiError && error.kind === "conflict";
      if (conflict) onAsked();
      setMessage(conflict ? "すでに作っています。できあがると表示されます。" : "作り始められませんでした。もう一度試してください。");
    }
    await client.invalidateQueries({ queryKey: ["digests"] });
    setAsking(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-md">
      <Button onClick={() => void build()} disabled={building || asking}>
        いま作る
      </Button>
      <p role="status" className="type-body-md">
        {message ??
          (building ? (
            following ? "作っています。できあがると表示されます。" : "作っています。"
          ) : fresh !== null ? (
            <Link to={`/digests/${fresh}`} className="tap text-primary underline underline-offset-4">
              新しいダイジェストがあります
            </Link>
          ) : null)}
      </p>
    </div>
  );
}

/** The latest digest, or the one named in the path, beside the list of every digest. */
export function DigestPage() {
  const layout = useLayout();
  const timeZone = useTimeZone();
  const named = idOf(useParams().digestId);
  const digests = useDigests();
  const items = digests.data?.items ?? [];
  const latest = items[0]?.id ?? null;
  const building = digests.data?.building ?? false;
  const failure = digests.data?.lastFailure ?? null;
  // Without a digest in the path, the page shows the latest one there was when it was opened: one made later,
  // on schedule, does not take the place of the one being read. One asked for on this page does, when it is done.
  const [pin, setPin] = useState<Pin>({ named, id: latest, following: false, building });
  let pinned = pin;
  if (pin.named !== named) {
    pinned = { ...pin, named, id: named === null ? latest : pin.id };
  } else if (pinned.id === null && latest !== null) {
    pinned = { ...pinned, id: latest };
  } else if (pinned.following && latest !== null && latest !== pinned.id) {
    pinned = { ...pinned, id: latest, following: false };
  }
  // Asked for and not made, the next digest made is not one asked for.
  if (pinned.building !== building) pinned = { ...pinned, building, following: building && pinned.following };
  if (pinned !== pin) setPin(pinned);
  const selected = named ?? pinned.id;
  const fresh = named === null && latest !== null && latest !== selected ? latest : null;
  const digest = useDigest(selected);
  const notFound = digest.error instanceof ApiError && digest.error.kind === "not_found";
  // Back from a source article, the digest and the list are where they were left. They are ready to be put
  // back once the digest shown has come, or will not come.
  const ready = digests.isSuccess && (selected === null || !digest.isPending);
  const narrowRegion = useScrollMemory("digest", ready);
  const listRegion = useScrollMemory("digest-list", ready);
  const bodyRegion = useScrollMemory("digest-body", ready);

  const list = items.length > 0 ? <DigestList items={items} selected={selected} timeZone={timeZone} /> : null;
  const shown = notFound ? (
    <p className="type-body-md">このダイジェストはありません。</p>
  ) : digest.isError ? (
    <ErrorNotice error={digest.error} onRetry={() => void digest.refetch()} />
  ) : digest.data ? (
    <DigestView digest={digest.data} timeZone={timeZone} />
  ) : selected !== null ? (
    <Loading />
  ) : null;

  return (
    <div className="flex h-full flex-col bg-surface">
      <header className="flex flex-wrap items-center gap-x-xl gap-y-sm border-b border-outline px-lg py-md md:px-2xl">
        <h1 className="type-headline-md">ダイジェスト</h1>
        <BuildNow
          building={building}
          following={pinned.following}
          fresh={fresh}
          onAsked={() => setPin((current) => ({ ...current, following: true }))}
        />
      </header>
      {failure && !building ? (
        <p role="alert" className="border-b border-outline px-lg py-sm type-body-md text-error md:px-2xl">
          {digestFailureLabel(formatFull(failure.at, timeZone), failure)}「いま作る」でやり直せます。
        </p>
      ) : null}
      {digests.isError ? <ErrorNotice error={digests.error} onRetry={() => void digests.refetch()} /> : null}
      {digests.isPending && !digests.isError ? <Loading /> : null}
      {digests.isSuccess && items.length === 0 ? (
        <div className="px-lg py-xl md:px-2xl">
          <NoDigest />
        </div>
      ) : null}
      {items.length > 0 ? (
        layout === "narrow" ? (
          <div ref={narrowRegion} className="flex min-h-0 flex-1 flex-col gap-2xl overflow-y-auto px-lg py-xl">
            {shown}
            {list}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1">
            <div ref={listRegion} className="w-list-min shrink-0 overflow-y-auto border-r border-outline p-sm">
              {list}
            </div>
            <div ref={bodyRegion} className="min-w-0 flex-1 overflow-y-auto px-2xl py-xl">
              {shown}
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}
