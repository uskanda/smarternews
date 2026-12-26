import type { ArticleSummary } from "@smarternews/core/api";
import { memo } from "react";
import { Link } from "react-router";
import { formatShort } from "@smarternews/client";
import { useTermMatcher } from "../api/queries.ts";
import { Badge, StarMark } from "../ui/controls.tsx";
import { Highlighted } from "./highlight.tsx";
import { SelectedMark } from "./SelectedMark.tsx";

/**
 * One line of the list. Importance four gets a highlighter stroke in the margin and five has its headline
 * marked; both are also said in words for people who cannot see the mark, and so is an unread row.
 * Memoized: moving the selection draws again only the row it leaves and the row it lands on.
 */
export const ArticleRow = memo(function ArticleRow({
  article,
  to,
  selected,
  sourceName,
  timeZone,
  now,
  time = "updated",
  excerpt = null,
  excerptFromNote = false,
  terms,
  compact = false,
}: {
  article: ArticleSummary;
  to: string;
  selected: boolean;
  /** The category of a generated article, the feed of a feed article. Null where every row would say the same. */
  sourceName: string | null;
  timeZone: string;
  /** The time of now in milliseconds, rounded to the minute so that the rows are drawn again once a minute at most. */
  now: number;
  /** Which time the row shows: when the article was last updated, or, in the recently read articles, when it was read. */
  time?: "updated" | "read";
  /** In search results: the text around the match, shown in place of the summary when there is one. */
  excerpt?: string | null;
  /** In search results: the excerpt was taken from a note of the reader's, which the row says before it. */
  excerptFromNote?: boolean;
  /** In search results: the words to mark in the headline and the excerpt. */
  terms?: readonly string[];
  /**
   * The format with titles only: one line of the title, with the name and the time on its right. The summary, the
   * count of sources and the badges of term groups are left out; the marks that help choose a row stay.
   */
  compact?: boolean;
}) {
  // A feed article has no importance, and so no mark.
  const marked = (article.importance ?? 0) >= 4;
  const headline = article.translatedTitle ?? article.title;
  // What the last follow-up added stands in the place of the summary, read or not, so the row keeps its height.
  // A search hit shows its excerpt instead: that is where the words were found.
  const updateNote = excerpt === null ? article.updateNote : null;
  const line = excerpt ?? updateNote ?? article.summary;
  // The term groups are judged by what the row shows: a group whose terms are only in the body gets no badge.
  const matcher = useTermMatcher();
  const groups = matcher.groupsIn([headline, line]);
  const shownTime = formatShort(time === "read" ? (article.readAt ?? article.updatedAt) : article.updatedAt, timeZone, new Date(now));
  const marks = (
    <>
      {marked ? (
        <span
          aria-hidden="true"
          className={`absolute left-xs w-xs rounded-sm bg-mark ${article.importance === 5 ? (compact ? "inset-y-sm" : "inset-y-md") : compact ? "top-sm h-lg" : "top-md h-lg"}`}
        />
      ) : null}
      {selected ? <SelectedMark /> : null}
    </>
  );
  const title = (
    <>
      {article.isRead ? null : <span className="sr-only">未読。</span>}
      {marked ? <span className="sr-only">重要度{article.importance}。</span> : null}
      <span data-title className={article.importance === 5 ? "headline-mark" : ""}>
        <Highlighted text={headline} terms={terms} groups={matcher} />
      </span>
    </>
  );
  if (compact) {
    // One line: the title takes what is left, and the name, the time and the marks that choose a row stay whole.
    return (
      <li
        data-compact
        data-read={article.isRead}
        data-importance={marked ? article.importance : undefined}
        className={`relative border-b border-outline ${selected ? "bg-selected" : ""}`}
      >
        {marks}
        <Link to={to} aria-current={selected ? "true" : undefined} className="flex items-baseline gap-md py-sm pr-lg pl-lg">
          <span title={headline} className={`min-w-0 flex-1 truncate ${article.isRead ? "type-body-md text-on-surface-muted" : "type-label-md"}`}>
            {title}
          </span>
          <span className="flex shrink-0 items-center gap-x-sm type-label-sm text-on-surface-muted">
            {article.revision > 0 ? <Badge>更新</Badge> : null}
            {article.unconfirmed ? <Badge tone="warning">未確認</Badge> : null}
            {article.starred ? <StarMark /> : null}
            {sourceName !== null ? <span className="max-w-[10em] truncate">{sourceName}</span> : null}
            <span className="tabular-nums">{shownTime}</span>
          </span>
        </Link>
      </li>
    );
  }
  return (
    <li
      data-read={article.isRead}
      data-importance={marked ? article.importance : undefined}
      className={`relative border-b border-outline ${selected ? "bg-selected" : ""}`}
    >
      {marks}
      <Link to={to} aria-current={selected ? "true" : undefined} className="flex flex-col gap-px py-md pr-lg pl-lg">
        <span className={article.isRead ? "type-body-md text-on-surface-muted" : "type-label-md"}>{title}</span>
        {excerpt !== null ? (
          <span data-excerpt className="line-clamp-2 type-body-md text-on-surface-muted">
            {excerptFromNote ? <span data-excerpt-note className="excerpt-note type-label-sm">メモ</span> : null}
            <Highlighted text={excerpt} terms={terms} groups={matcher} />
          </span>
        ) : updateNote !== null ? (
          <span data-update-note className="line-clamp-1 type-body-md text-on-surface-muted">
            更新：
            <Highlighted text={updateNote} terms={terms} groups={matcher} />
          </span>
        ) : (
          <span className="line-clamp-1 type-body-md text-on-surface-muted">
            <Highlighted text={article.summary} terms={terms} groups={matcher} />
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-md gap-y-xs type-label-sm text-on-surface-muted">
          {sourceName !== null ? <span>{sourceName}</span> : null}
          <span className="tabular-nums">{shownTime}</span>
          {article.origin === "generated" ? <span>出典{article.refCount}件</span> : null}
          {article.revision > 0 ? <Badge>更新</Badge> : null}
          {article.unconfirmed ? <Badge tone="warning">未確認</Badge> : null}
          {article.starred ? <StarMark /> : null}
          {/* A starred story moved on: shown until the reader has read every later article. */}
          {article.starred && article.unreadFollowUps > 0 ? <Badge>続報あり</Badge> : null}
          {groups.map((group) => (
            <span key={group.id} data-term-badge className="term-badge" data-term={group.color}>
              {group.name}
            </span>
          ))}
        </span>
      </Link>
    </li>
  );
});
