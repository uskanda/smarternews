import { formatFull } from "@smarternews/client";
import { useEffect, useId } from "react";
import { Link } from "react-router";
import { useDigest, useLatestDigest, useRecordDigestOpened, useTimeZone } from "../api/queries.ts";
import { DigestBody } from "../digests/DigestBody.tsx";
import { MarkPeriodRead } from "../digests/MarkPeriodRead.tsx";
import { foldDigest, useFoldedDigest } from "../lib/digest-fold.ts";
import { ErrorNotice, Loading } from "../ui/controls.tsx";

/**
 * The latest digest of a period, above the rows of the unread articles: what the morning starts with. It can be
 * folded to its heading; the fold is kept for that digest in this browser, so the next digest is shown open.
 * A source article is opened in the list the digest stands in (`to`). Nothing is shown before the first digest.
 * `afterRead` is called once the unread articles of the period were marked read, and once that was undone.
 */
export function LatestDigest({ to, afterRead }: { to: (articleId: number) => string; afterRead: (what: "marked" | "undone") => void }) {
  const latest = useLatestDigest().data ?? null;
  const folded = useFoldedDigest();
  const timeZone = useTimeZone();
  const id = useId();
  const open = latest !== null && folded !== latest.id;
  const digest = useDigest(open ? latest.id : null);
  const recordOpened = useRecordDigestOpened();
  const shown = open ? digest.data : undefined;
  // Shown in full here, the digest is opened as on its own page: the mark beside the entry of digests goes.
  useEffect(() => {
    if (shown) recordOpened(shown);
  }, [shown, recordOpened]);
  if (latest === null) return null;

  return (
    <section aria-labelledby={`${id}-title`} data-latest-digest className="flex flex-col border-b border-outline bg-background">
      <h2 id={`${id}-title`} className="flex">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => foldDigest(open ? latest.id : null)}
          className="tap flex min-w-0 flex-1 cursor-pointer items-center gap-sm px-lg py-sm text-left type-label-md"
        >
          <span aria-hidden="true" className={`inline-block type-label-sm text-on-surface-muted ${open ? "" : "-rotate-90"}`}>
            ▾
          </span>
          <span className="min-w-0 truncate tabular-nums">{formatFull(latest.createdAt, timeZone)} のダイジェスト</span>
        </button>
      </h2>
      {open ? (
        <div id={`${id}-body`} className="flex flex-col gap-md px-lg pb-lg">
          {digest.isError ? <ErrorNotice error={digest.error} onRetry={() => void digest.refetch()} /> : null}
          {digest.isPending && !digest.isError ? <Loading /> : null}
          {digest.data ? <DigestBody digest={digest.data} to={to} dense /> : null}
          <div className="flex flex-wrap items-center gap-x-lg gap-y-sm">
            <MarkPeriodRead digestId={latest.id} after={afterRead} />
            <Link to={`/digests/${latest.id}`} className="tap type-body-md text-primary underline underline-offset-4">
              ダイジェストの画面で開く
            </Link>
          </div>
        </div>
      ) : null}
    </section>
  );
}
