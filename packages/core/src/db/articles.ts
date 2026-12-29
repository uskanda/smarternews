import type {
  Article,
  ArticleAttachment,
  ArticleEvent,
  ArticleList,
  ArticleListQuery,
  ArticlePage,
  ArticleRef,
  ArticleSearchHit,
  ArticleSearchQuery,
  ArticleSearchResult,
  ArticleSummary,
  ArticleUpdate,
  AutoSummarySource,
  Counts,
  FullContent,
  FullContentError,
  FullContentErrorReason,
  FullContentStatus,
  Kind,
  ListSort,
  Origin,
  Registration,
  SeenArticle,
} from "../api.ts";
import { FEED_STATS_DAYS, INFREQUENT_FEED_MAX, listSortSchema } from "../api.ts";
import { DomainError, notFound } from "../errors.ts";
import { renderMarkdown } from "../markdown.ts";
import { searchBody } from "../search/plain.ts";
import { charCount, parseSearchTerms, searchExcerpt, SHORT_TERM_CHARS } from "../search/text.ts";
import { transaction, type Database } from "./database.ts";
import { bool, num, numOrNull, str, strOrNull, type Row } from "./rows.ts";
import { annotationsOf } from "./annotations.ts";
import { mentionsOf } from "./mentions.ts";
import { isMissed, markMissed, unmarkMissed } from "./misses.ts";
import { deleteArticleTranslation, findArticleTranslation } from "./translations.ts";

/**
 * The condition every query must carry that is about generated articles only: follow-ups, event matching,
 * the RSS output and the 180-day purge. Feed articles share the table and must never take part in these.
 */
const GENERATED = "origin = 'generated'";

/** Whether the article of the given table alias has an annotation: a highlight or a note on the whole article. */
export function hasAnnotation(alias: string): string {
  return `EXISTS (SELECT 1 FROM annotations ann WHERE ann.article_id = ${alias}.id)`;
}

/**
 * Whether the article of the given table alias is one the reader keeps: it has a star or an annotation. Such
 * an article is never hidden by filters, nor counted as hidden, and outlives the retention period.
 */
export function keptByReader(alias: string): string {
  return `(${alias}.starred = 1 OR ${hasAnnotation(alias)})`;
}

/**
 * Whether the article of the given table alias is hidden by filters: a feed article that an enabled filter
 * hides, unless the reader keeps it with a star or an annotation. Every list, count, "mark all as read" and
 * the summaries leave such a row out. A generated article is never hidden.
 */
export function hiddenByFilters(alias: string): string {
  return `(${alias}.filtered = 1 AND NOT ${keptByReader(alias)})`;
}

/**
 * Whether the article of the given table alias is a hidden duplicate: a feed article recorded as a duplicate
 * of one another feed delivered first, while duplicate removal is on. Such a row is left out of the lists
 * and counts over everything and over categories, waits for no summary, and is read with the article kept
 * for it. Switched off, recorded duplicates are like any other article; the record stays.
 */
export function hiddenDuplicate(alias: string): string {
  return `(${alias}.duplicate_of IS NOT NULL AND coalesce((SELECT s.remove_duplicates FROM settings s WHERE s.id = 1), 1) = 1)`;
}

/** A summary is tried this many times; after that the article stays without one. */
export const SUMMARY_ATTEMPTS = 2;

/**
 * A feed article `a` that waits for a summary: its feed summarises, it was stored after the feed began to,
 * and it is unread, visible, without a summary and not given up on.
 */
/**
 * Everything that makes a feed article one that gets a summary, apart from whether it has been read. A rule
 * that asked for the summary makes it one whatever its feed says.
 */
const CAN_BE_SUMMARIZED = `a.origin = 'feed' AND a.auto_summary IS NULL AND a.auto_summary_skipped = 0
  AND a.auto_summary_attempts < ${SUMMARY_ATTEMPTS} AND NOT ${hiddenByFilters("a")}
  AND (a.rule_summary_requested_at IS NOT NULL
    OR EXISTS (SELECT 1 FROM feeds f WHERE f.id = a.feed_id AND f.auto_summarize = 1 AND a.created_at > f.auto_summarize_since))`;

// An article that was read is left out, and so is a hidden duplicate, whose summary the kept article has;
// either is in, though, when a reader opened it while its summary was waited for, or a rule asked for it.
const WAITING_FOR_SUMMARY = `${CAN_BE_SUMMARIZED}
  AND ((a.is_read = 0 AND NOT ${hiddenDuplicate("a")}) OR a.auto_summary_requested_at IS NOT NULL OR a.rule_summary_requested_at IS NOT NULL)`;

/**
 * A feed article `a` that waits for its full content: its feed fetches full content, it was stored after the
 * feed began to, it has neither full content nor a failure, and it is unread and visible. A hidden duplicate
 * is left out: it is read with the article kept for it, and its page would be fetched for nobody. A failed
 * article is not tried again unless a reader asks.
 */
const WAITING_FOR_FULL_CONTENT = `a.origin = 'feed' AND a.full_content_status IS NULL AND a.is_read = 0
  AND NOT ${hiddenByFilters("a")} AND NOT ${hiddenDuplicate("a")}
  AND EXISTS (SELECT 1 FROM feeds f WHERE f.id = a.feed_id AND f.fetch_full_content = 1 AND a.created_at > f.fetch_full_content_since)`;

/** How many steps the chain of a story is followed at most, back or forward, and how many articles it gives. */
const CHAIN_LIMIT = 20;

/**
 * Whether the generated article of the given table alias follows a starred one up: one of the articles its chain
 * of earlier articles reaches in at most `CHAIN_LIMIT` steps, itself left out, has a star.
 */
function followsStarred(alias: string): string {
  return `(${alias}.origin = 'generated' AND ${alias}.previous_article_id IS NOT NULL AND EXISTS (
    WITH RECURSIVE up(id, depth) AS (
      SELECT ${alias}.previous_article_id, 1
      UNION SELECT p.previous_article_id, up.depth + 1 FROM up JOIN articles p ON p.id = up.id
       WHERE up.depth < ${CHAIN_LIMIT} AND p.previous_article_id IS NOT NULL
    )
    SELECT 1 FROM up JOIN articles s ON s.id = up.id WHERE s.starred = 1 AND s.id <> ${alias}.id))`;
}

/**
 * For a starred generated article `a`, the unread articles among those that follow it up, followed forward at most
 * `CHAIN_LIMIT` steps, itself left out. Zero for any other article.
 */
const UNREAD_FOLLOW_UPS = `CASE WHEN a.origin = 'generated' AND a.starred = 1 THEN (
    WITH RECURSIVE down(id, depth) AS (
      SELECT c.id, 1 FROM articles c WHERE c.previous_article_id = a.id
      UNION SELECT c.id, down.depth + 1 FROM down JOIN articles c ON c.previous_article_id = down.id
       WHERE down.depth < ${CHAIN_LIMIT}
    )
    SELECT count(DISTINCT d.id) FROM down d JOIN articles r ON r.id = d.id WHERE r.is_read = 0 AND d.id <> a.id
  ) ELSE 0 END`;

export const SUMMARY_COLUMNS = `a.*,
  (SELECT url FROM article_refs r WHERE r.article_id = a.id ORDER BY r.position LIMIT 1) AS primary_url,
  (SELECT count(*) FROM article_refs r WHERE r.article_id = a.id) AS ref_count,
  ${followsStarred("a")} AS follows_starred,
  ${UNREAD_FOLLOW_UPS} AS unread_follow_ups`;

function toEvent(row: Row): ArticleEvent | null {
  const startsAt = strOrNull(row.event_starts_at);
  const endsAt = strOrNull(row.event_ends_at);
  if (startsAt === null || endsAt === null) return null;
  return {
    startsAt,
    endsAt,
    venue: strOrNull(row.event_venue),
    fee: strOrNull(row.event_fee),
    registration: (strOrNull(row.event_registration) ?? "unknown") as Registration,
  };
}

export function toSummary(row: Row): ArticleSummary {
  return {
    id: num(row.id),
    categoryId: numOrNull(row.category_id),
    origin: str(row.origin) as Origin,
    feedId: numOrNull(row.feed_id),
    author: strOrNull(row.author),
    kind: str(row.kind) as Kind,
    title: str(row.title),
    translatedTitle: strOrNull(row.translated_title),
    summary: str(row.summary),
    impact: strOrNull(row.impact),
    updateNote: strOrNull(row.update_note),
    importance: numOrNull(row.importance),
    unconfirmed: bool(row.unconfirmed),
    firstPublishedAt: str(row.first_published_at),
    updatedAt: str(row.updated_at),
    rankAt: str(row.rank_at),
    revision: num(row.revision),
    isRead: bool(row.is_read),
    readAt: strOrNull(row.read_at),
    openedAt: strOrNull(row.opened_at),
    starred: bool(row.starred),
    starredAt: strOrNull(row.starred_at),
    followsStarred: bool(row.follows_starred),
    unreadFollowUps: num(row.unread_follow_ups),
    primaryUrl: strOrNull(row.primary_url),
    refCount: num(row.ref_count),
    event: toEvent(row),
  };
}

/**
 * The sources of an article. A source is new when a follow-up added it after the time the reader last read the
 * article before a rewrite; without either time it is not.
 */
function refsOf(db: Database, articleId: number): ArticleRef[] {
  return db
    .prepare(
      `SELECT r.url, r.site_name, r.title, r.published_at, r.reason, r.importance,
              (a.origin = 'generated' AND r.added_at > a.read_before_update_at) AS is_new
         FROM article_refs r JOIN articles a ON a.id = r.article_id
        WHERE r.article_id = ? ORDER BY r.position, r.id`,
    )
    .all(articleId)
    .map((row) => ({
      url: str(row.url),
      siteName: str(row.site_name),
      title: str(row.title),
      publishedAt: strOrNull(row.published_at),
      reason: strOrNull(row.reason),
      importance: numOrNull(row.importance),
      isNew: row.is_new === 1,
    }));
}

/**
 * The notes of the rewrites since the reader last read the article before a rewrite, oldest first: every note written
 * after that time, by the same measure that makes a source new. In an article never read, the note of the last rewrite
 * only, none when that rewrite had none. None for an article never rewritten and for a feed article.
 */
function updateNotesOf(db: Database, row: Row): Article["updateNotes"] {
  if (str(row.origin) !== "generated" || num(row.revision) === 0) return [];
  const readBefore = strOrNull(row.read_before_update_at);
  const [condition, value] = readBefore === null ? ["created_at = ?", str(row.updated_at)] : ["created_at > ?", readBefore];
  return db
    .prepare(`SELECT note, created_at FROM article_update_notes WHERE article_id = ? AND ${condition} ORDER BY created_at, id`)
    .all(num(row.id), value)
    .map((note) => ({ note: str(note.note), createdAt: str(note.created_at) }));
}

/** The earlier articles on the story, newest first, followed one by one until one is gone or the chain comes back. */
function previousArticlesOf(db: Database, row: Row): Article["previousArticles"] {
  const statement = db.prepare("SELECT id, title, first_published_at, previous_article_id FROM articles WHERE id = ?");
  const seen = new Set([num(row.id)]);
  const chain: Article["previousArticles"] = [];
  let next = numOrNull(row.previous_article_id);
  while (next !== null && !seen.has(next) && chain.length < CHAIN_LIMIT) {
    const earlier = statement.get(next);
    if (!earlier) break;
    seen.add(next);
    chain.push({ id: next, title: str(earlier.title), firstPublishedAt: str(earlier.first_published_at) });
    next = numOrNull(earlier.previous_article_id);
  }
  return chain;
}

/** How many later articles are looked at, at most, before the newest of them are chosen. */
const LATER_ARTICLES_SCAN = 200;

/**
 * The later articles on the story, newest first by first publication, at most `CHAIN_LIMIT`: every article that
 * follows this one up, and those that follow them up, found one step at a time. An article already found is not
 * followed again, so a chain that comes back on itself ends.
 */
function laterArticlesOf(db: Database, id: number): Article["laterArticles"] {
  const statement = db.prepare("SELECT id, title, first_published_at FROM articles WHERE previous_article_id = ? ORDER BY id");
  const seen = new Set([id]);
  const found: Article["laterArticles"] = [];
  let step = [id];
  while (step.length > 0 && found.length < LATER_ARTICLES_SCAN) {
    const next: number[] = [];
    for (const from of step) {
      for (const later of statement.all(from)) {
        const laterId = num(later.id);
        if (seen.has(laterId)) continue;
        seen.add(laterId);
        found.push({ id: laterId, title: str(later.title), firstPublishedAt: str(later.first_published_at) });
        next.push(laterId);
      }
    }
    step = next;
  }
  return found
    .sort((a, b) => b.firstPublishedAt.localeCompare(a.firstPublishedAt) || b.id - a.id)
    .slice(0, CHAIN_LIMIT);
}

/** The duplicates recorded against an article, with their feed, in the order they were stored. */
function otherFeedsOf(db: Database, articleId: number): Article["otherFeeds"] {
  return db
    .prepare(
      `SELECT d.id, d.feed_id, f.title FROM articles d JOIN feeds f ON f.id = d.feed_id
        WHERE d.duplicate_of = ? AND NOT ${hiddenByFilters("d")} ORDER BY d.created_at, d.id`,
    )
    .all(articleId)
    .map((row) => ({ articleId: num(row.id), feedId: num(row.feed_id), feedTitle: str(row.title) }));
}

/** The generated article a run wrote a feed article into; null when none did. */
function summarizedInOf(db: Database, row: Row): Article["summarizedIn"] {
  const id = numOrNull(row.summarized_in);
  if (id === null) return null;
  const target = db.prepare("SELECT title FROM articles WHERE id = ?").get(id);
  return target ? { id, title: str(target.title) } : null;
}

/** The feed articles a run wrote into a generated article, in the order they were stored, without hidden ones. */
function feedArticlesOf(db: Database, articleId: number): Article["feedArticles"] {
  return db
    .prepare(
      `SELECT d.id, d.feed_id, d.title, f.title AS feed_title FROM articles d JOIN feeds f ON f.id = d.feed_id
        WHERE d.summarized_in = ? AND NOT ${hiddenByFilters("d")} ORDER BY d.created_at, d.id`,
    )
    .all(articleId)
    .map((row) => ({ articleId: num(row.id), feedId: num(row.feed_id), feedTitle: str(row.feed_title), title: str(row.title) }));
}

function fullContentOf(row: Row): FullContent | null {
  const body = strOrNull(row.full_content);
  if (body === null || str(row.full_content_status) !== "fetched") return null;
  return { body, bodyHtml: renderMarkdown(body, { images: "relayed" }), fetchedAt: str(row.full_content_at) };
}

function fullContentStatusOf(db: Database, row: Row): FullContentStatus {
  const status = strOrNull(row.full_content_status);
  if (status === "fetched" || status === "failed") return status;
  return db.prepare(`SELECT 1 FROM articles a WHERE a.id = ? AND ${WAITING_FOR_FULL_CONTENT}`).get(num(row.id)) !== undefined ? "waiting" : "none";
}

function fullContentErrorOf(row: Row): FullContentError | null {
  if (str(row.full_content_status) !== "failed") return null;
  return { reason: str(row.full_content_error) as FullContentErrorReason, detail: strOrNull(row.full_content_error_detail) };
}

const ATTACHMENT_KINDS = new Set(["image", "audio", "video", "other"]);

/**
 * The stored attachments of a feed article. A list that cannot be read, and an entry without an address or a
 * known kind, count as none. The image address is left for the relay to fill in (`relayArticleImages`).
 */
function attachmentsOf(row: Row): ArticleAttachment[] {
  const stored = strOrNull(row.attachments);
  if (stored === null || str(row.origin) !== "feed") return [];
  let entries: unknown;
  try {
    entries = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];
  const textOrNull = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : null);
  const primaryUrl = strOrNull(row.primary_url);
  return entries.flatMap((entry: Record<string, unknown> | null): ArticleAttachment[] => {
    if (!entry || typeof entry.url !== "string" || !ATTACHMENT_KINDS.has(String(entry.kind))) return [];
    return [
      {
        url: entry.url,
        kind: entry.kind as ArticleAttachment["kind"],
        mimeType: textOrNull(entry.mimeType),
        size: typeof entry.size === "number" && Number.isSafeInteger(entry.size) ? entry.size : null,
        title: textOrNull(entry.title),
        thumbnailOf: entry.thumbnail === true ? primaryUrl : null,
        imageUrl: null,
      },
    ];
  });
}

function toArticle(db: Database, row: Row): Article {
  const id = num(row.id);
  const body = str(row.body);
  const autoSummary = strOrNull(row.auto_summary);
  return {
    ...toSummary(row),
    body,
    bodyHtml: renderMarkdown(body, { images: str(row.origin) === "feed" ? "relayed" : "none" }),
    autoSummary:
      autoSummary === null
        ? null
        : { text: autoSummary, source: str(row.auto_summary_source) as AutoSummarySource, createdAt: str(row.auto_summary_at) },
    autoSummaryPending:
      autoSummary === null && db.prepare(`SELECT 1 FROM articles a WHERE a.id = ? AND ${WAITING_FOR_SUMMARY}`).get(id) !== undefined,
    translatable: db.prepare("SELECT 1 FROM feeds WHERE id = ? AND translate = 1").get(numOrNull(row.feed_id)) !== undefined,
    sourceLanguage: strOrNull(row.source_language),
    translation: findArticleTranslation(db, id, { translatedTitle: strOrNull(row.translated_title), sourceLanguage: strOrNull(row.source_language) }),
    fullContent: fullContentOf(row),
    fullContentStatus: fullContentStatusOf(db, row),
    fullContentError: fullContentErrorOf(row),
    snippetOnly: bool(row.snippet_only),
    previousArticleId: numOrNull(row.previous_article_id),
    previousArticles: previousArticlesOf(db, row),
    laterArticles: laterArticlesOf(db, id),
    otherFeeds: otherFeedsOf(db, id),
    summarizedIn: summarizedInOf(db, row),
    feedArticles: str(row.origin) === "generated" ? feedArticlesOf(db, id) : [],
    refs: refsOf(db, id),
    updateNotes: updateNotesOf(db, row),
    topics: db
      .prepare("SELECT t.id, t.text FROM article_topics at JOIN topics t ON t.id = at.topic_id WHERE at.article_id = ? ORDER BY t.id")
      .all(id)
      .map((topic) => ({ id: num(topic.id), text: str(topic.text) })),
    annotations: annotationsOf(db, id),
    mentions: mentionsOf(db, id),
    attachments: attachmentsOf(row),
    missed: isMissed(db, id),
    followUpsStopped: bool(row.follow_ups_stopped),
  };
}

export function getArticle(db: Database, id: number): Article {
  const row = db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM articles a WHERE a.id = ?`).get(id);
  if (!row) throw notFound("article", id);
  return toArticle(db, row);
}

export function listArticleIds(db: Database, categoryId: number): number[] {
  return db
    .prepare("SELECT id FROM articles WHERE category_id = ? ORDER BY id")
    .all(categoryId)
    .map((row) => num(row.id));
}

// ---- writing -----------------------------------------------------------------------------------

export interface EventFields {
  key: string;
  startsAt: string;
  endsAt: string;
  venue: string | null;
  fee: string | null;
  registration: Registration;
}

export interface ArticleContent {
  title: string;
  summary: string;
  body: string;
  impact: string | null;
  importance: number;
  unconfirmed: boolean;
  snippetOnly: boolean;
  event: EventFields | null;
}

/** A source to store. The reason and importance of its judgement may be left out, and are then stored as null. */
export type NewRef = Omit<ArticleRef, "reason" | "importance" | "isNew"> & { reason?: string | null; importance?: number | null };

/**
 * Adds sources after the ones an article has, each with the time it was added. A URL it already has is skipped, so
 * its first reason and time stay.
 */
function addRefs(db: Database, articleId: number, refs: NewRef[], now: string): void {
  let position = num(db.prepare("SELECT coalesce(max(position), -1) + 1 AS next FROM article_refs WHERE article_id = ?").get(articleId)!.next);
  const statement = db.prepare(
    "INSERT OR IGNORE INTO article_refs (article_id, url, site_name, title, published_at, reason, importance, position, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  for (const ref of refs) {
    const result = statement.run(
      articleId,
      ref.url,
      ref.siteName,
      ref.title,
      ref.publishedAt,
      ref.reason || null,
      ref.importance ?? null,
      position,
      now,
    );
    if (num(result.changes) > 0) position += 1;
  }
}

function addTopics(db: Database, articleId: number, topicIds: number[]): void {
  const statement = db.prepare("INSERT OR IGNORE INTO article_topics (article_id, topic_id) VALUES (?, ?)");
  for (const topicId of topicIds) statement.run(articleId, topicId);
}

export function insertArticle(
  db: Database,
  input: ArticleContent & {
    categoryId: number;
    kind: Kind;
    now: string;
    previousArticleId: number | null;
    refs: NewRef[];
    topicIds: number[];
  },
): number {
  const result = db
    .prepare(
      `INSERT INTO articles
         (category_id, kind, title, summary, body, impact, importance, unconfirmed, snippet_only, first_published_at,
          updated_at, created_at, previous_article_id, event_key, event_starts_at, event_ends_at, event_venue, event_fee,
          event_registration)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.categoryId,
      input.kind,
      input.title,
      input.summary,
      input.body,
      input.impact,
      input.importance,
      input.unconfirmed ? 1 : 0,
      input.snippetOnly ? 1 : 0,
      input.now,
      input.now,
      input.now,
      input.previousArticleId,
      input.event?.key ?? null,
      input.event?.startsAt ?? null,
      input.event?.endsAt ?? null,
      input.event?.venue ?? null,
      input.event?.fee ?? null,
      input.event?.registration ?? null,
    );
  const id = num(result.lastInsertRowid);
  addRefs(db, id, input.refs, input.now);
  addTopics(db, id, input.topicIds);
  return id;
}

/**
 * Rewrites an article with a follow-up: new content, more references, unread again, one revision further. The
 * note on what the rewrite adds replaces the article's note, even when there is none: the article's note is that of
 * the last rewrite, which the lists show. A note is also kept with the time of the rewrite, so that the notes of
 * every rewrite since the reader last read the article can be shown; a rewrite without a note keeps nothing. The time
 * the article was read is kept as the time it was read before the rewrite; an article still unread keeps the earlier
 * such time, so that the sources and notes of every rewrite since the reader last read it are new.
 */
export function reviseArticle(
  db: Database,
  id: number,
  input: ArticleContent & { now: string; refs: NewRef[]; topicIds: number[]; updateNote?: string | null },
): void {
  db.prepare(
    `UPDATE articles
        SET title = ?, summary = ?, body = ?, impact = ?, importance = max(importance, ?), unconfirmed = ?,
            snippet_only = ?, updated_at = ?, revision = revision + 1, update_note = ?,
            read_before_update_at = coalesce(read_at, read_before_update_at), is_read = 0, read_at = NULL,
            event_key = coalesce(?, event_key), event_starts_at = coalesce(?, event_starts_at),
            event_ends_at = coalesce(?, event_ends_at), event_venue = coalesce(?, event_venue),
            event_fee = coalesce(?, event_fee),
            event_registration = CASE WHEN ? IS NULL OR ? = 'unknown' THEN event_registration ELSE ? END
      WHERE id = ?`,
  ).run(
    input.title,
    input.summary,
    input.body,
    input.impact,
    input.importance,
    input.unconfirmed ? 1 : 0,
    input.snippetOnly ? 1 : 0,
    input.now,
    input.updateNote ?? null,
    input.event?.key ?? null,
    input.event?.startsAt ?? null,
    input.event?.endsAt ?? null,
    input.event?.venue ?? null,
    input.event?.fee ?? null,
    input.event?.registration ?? null,
    input.event?.registration ?? null,
    input.event?.registration ?? null,
    id,
  );
  if (input.updateNote) {
    db.prepare("INSERT INTO article_update_notes (article_id, note, created_at) VALUES (?, ?, ?)").run(id, input.updateNote, input.now);
  }
  addRefs(db, id, input.refs, input.now);
  addTopics(db, id, input.topicIds);
}

// ---- reading for the pipeline ------------------------------------------------------------------

export interface ArticleDigest {
  id: number;
  title: string;
  summary: string;
  body: string;
  firstPublishedAt: string;
  /** The reader marked the article as a miss: a run writes no follow-up to it. */
  missed: boolean;
  /** The reader stopped the follow-ups of the article: a run writes none. */
  followUpsStopped: boolean;
}

/** The columns of a digest, with whether the article has a miss. */
const DIGEST_COLUMNS = "a.*, EXISTS (SELECT 1 FROM misses m WHERE m.article_id = a.id) AS missed";

function toDigest(row: Row): ArticleDigest {
  return {
    id: num(row.id),
    title: str(row.title),
    summary: str(row.summary),
    body: str(row.body),
    firstPublishedAt: str(row.first_published_at),
    missed: bool(row.missed),
    followUpsStopped: bool(row.follow_ups_stopped),
  };
}

/** News articles of the category touched since the given time: what a new page could be a follow-up to. */
export function recentNewsArticles(db: Database, categoryId: number, since: string): ArticleDigest[] {
  return db
    .prepare(`SELECT ${DIGEST_COLUMNS} FROM articles a WHERE a.${GENERATED} AND a.category_id = ? AND a.kind = 'news' AND a.updated_at >= ? ORDER BY a.id`)
    .all(categoryId, since)
    .map(toDigest);
}

/**
 * What a new page could be a follow-up to on the stories the reader starred: the starred news articles of the
 * category updated since the given time, most recently updated first, each replaced by the newest article of its
 * chain of later articles, so that the story stays one chain. Where the chain forks it goes on with the article
 * first published last; it stops after `CHAIN_LIMIT` steps and where it comes back. An article in `exclude`, which
 * the caller has already, is left out without counting; so is one found twice. At most `limit` articles.
 */
export function starredStoryTips(db: Database, categoryId: number, since: string, limit: number, exclude: ReadonlySet<number> = new Set()): ArticleDigest[] {
  const starred = db
    .prepare(
      `SELECT id FROM articles WHERE ${GENERATED} AND category_id = ? AND kind = 'news' AND starred = 1 AND updated_at >= ?
        ORDER BY updated_at DESC, id DESC`,
    )
    .all(categoryId, since)
    .map((row) => num(row.id));
  const laterOne = db.prepare(
    `SELECT id FROM articles WHERE ${GENERATED} AND category_id = ? AND previous_article_id = ?
      ORDER BY first_published_at DESC, id DESC LIMIT 1`,
  );
  const read = db.prepare(`SELECT ${DIGEST_COLUMNS} FROM articles a WHERE a.id = ?`);
  const tips: ArticleDigest[] = [];
  const taken = new Set<number>();
  for (const id of starred) {
    if (tips.length >= limit) break;
    let tip = id;
    const seen = new Set([id]);
    for (let step = 0; step < CHAIN_LIMIT; step += 1) {
      const later = laterOne.get(categoryId, tip);
      if (!later || seen.has(num(later.id))) break;
      tip = num(later.id);
      seen.add(tip);
    }
    if (taken.has(tip) || exclude.has(tip)) continue;
    taken.add(tip);
    tips.push(toDigest(read.get(tip)!));
  }
  return tips;
}

/**
 * The headlines of the generated articles of a topic, the latest written or updated first, at most `limit`.
 * Feed articles are left out. No time limit applies.
 */
export function recentTopicHeadlines(db: Database, topicId: number, limit = 10): string[] {
  return db
    .prepare(
      `SELECT a.title FROM article_topics t JOIN articles a ON a.id = t.article_id
        WHERE t.topic_id = ? AND a.${GENERATED} ORDER BY a.updated_at DESC, a.id DESC LIMIT ?`,
    )
    .all(topicId, limit)
    .map((row) => str(row.title));
}

/** Event articles of the category whose event has not ended. */
export function openEventArticles(db: Database, categoryId: number, now: string): ArticleDigest[] {
  return db
    .prepare(`SELECT ${DIGEST_COLUMNS} FROM articles a WHERE a.${GENERATED} AND a.category_id = ? AND a.kind = 'event' AND a.event_ends_at >= ? ORDER BY a.id`)
    .all(categoryId, now)
    .map(toDigest);
}

export function findEventByKey(db: Database, categoryId: number, key: string): ArticleDigest | null {
  const row = db
    .prepare(`SELECT ${DIGEST_COLUMNS} FROM articles a WHERE a.${GENERATED} AND a.category_id = ? AND a.event_key = ? ORDER BY a.id LIMIT 1`)
    .get(categoryId, key);
  return row ? toDigest(row) : null;
}

// ---- summaries of feed articles ----------------------------------------------------------------

export interface ArticleToSummarize {
  id: number;
  title: string;
  /** The article's page, or null when the feed gave none. */
  url: string | null;
  /** What the feed delivered, without markup. */
  contentText: string;
}

/**
 * The feed article that is summarised next: of those that wait, what a reader asked for last, then what a rule
 * asked for last, then the newest by the time the lists sort by.
 */
export function nextArticleToSummarize(db: Database): ArticleToSummarize | null {
  const row = db
    .prepare(
      `SELECT a.id, a.title, a.content_text,
              (SELECT url FROM article_refs r WHERE r.article_id = a.id ORDER BY r.position LIMIT 1) AS url
         FROM articles a WHERE ${WAITING_FOR_SUMMARY}
        ORDER BY a.auto_summary_requested_at IS NULL, a.auto_summary_requested_at DESC,
                 a.rule_summary_requested_at IS NULL, a.rule_summary_requested_at DESC, a.updated_at DESC, a.id DESC LIMIT 1`,
    )
    .get();
  return row ? { id: num(row.id), title: str(row.title), url: strOrNull(row.url), contentText: str(row.content_text) } : null;
}

/**
 * Notes that a reader has the article open and wants its summary. The article then goes before the others
 * and keeps waiting after it is read. False when the article is not one that gets a summary.
 */
export function requestAutoSummary(db: Database, id: number, now: string): boolean {
  getArticle(db, id);
  return num(db.prepare(`UPDATE articles AS a SET auto_summary_requested_at = ? WHERE a.id = ? AND ${CAN_BE_SUMMARIZED}`).run(now, id).changes) > 0;
}

export function saveAutoSummary(db: Database, id: number, summary: { text: string; source: AutoSummarySource; now: string }): void {
  db.prepare("UPDATE articles SET auto_summary = ?, auto_summary_source = ?, auto_summary_at = ? WHERE id = ?").run(
    summary.text,
    summary.source,
    summary.now,
    id,
  );
}

/** Counts a failed call. At `SUMMARY_ATTEMPTS` the article no longer waits. */
export function recordSummaryFailure(db: Database, id: number): void {
  db.prepare("UPDATE articles SET auto_summary_attempts = auto_summary_attempts + 1 WHERE id = ?").run(id);
}

/** Marks an article as having too little text to summarise, so that it no longer waits. */
export function skipAutoSummary(db: Database, id: number): void {
  db.prepare("UPDATE articles SET auto_summary_skipped = 1 WHERE id = ?").run(id);
}

// ---- full content of feed articles -------------------------------------------------------------

export interface ArticleForFullContent {
  id: number;
  /** The article's page, or null when the feed gave none. */
  url: string | null;
  /** What the feed delivered, without markup. The full content must not be shorter. */
  contentText: string;
  /** The feed's content selector, or null for what Readability finds. */
  contentSelector: string | null;
}

const FULL_CONTENT_COLUMNS = `a.id, a.content_text,
  (SELECT url FROM article_refs r WHERE r.article_id = a.id ORDER BY r.position LIMIT 1) AS url,
  (SELECT f.content_selector FROM feeds f WHERE f.id = a.feed_id) AS content_selector`;

function toArticleForFullContent(row: Row): ArticleForFullContent {
  return { id: num(row.id), url: strOrNull(row.url), contentText: str(row.content_text), contentSelector: strOrNull(row.content_selector) };
}

/** The feed article whose full content is fetched next: of those that wait, the one stored last. */
export function nextArticleForFullContent(db: Database): ArticleForFullContent | null {
  const row = db
    .prepare(`SELECT ${FULL_CONTENT_COLUMNS} FROM articles a WHERE ${WAITING_FOR_FULL_CONTENT} ORDER BY a.created_at DESC, a.id DESC LIMIT 1`)
    .get();
  return row ? toArticleForFullContent(row) : null;
}

/**
 * One feed article as a request for its full content needs it, with where it stands: fetched, failed, or
 * neither. Refuses a generated article, which has no full content, and an article that does not exist.
 */
export function articleForFullContent(
  db: Database,
  id: number,
): ArticleForFullContent & { status: "fetched" | "failed" | null; fullContentText: string | null; feedFetchesFullContent: boolean } {
  const row = db
    .prepare(
      `SELECT ${FULL_CONTENT_COLUMNS}, a.origin, a.full_content_status, a.full_content_text,
              (SELECT f.fetch_full_content FROM feeds f WHERE f.id = a.feed_id) AS feed_fetches
         FROM articles a WHERE a.id = ?`,
    )
    .get(id);
  if (!row) throw notFound("article", id);
  if (str(row.origin) !== "feed") {
    throw new DomainError("invalid", `article ${id} is not a feed article`, [{ path: "id", message: "only a feed article has full content" }]);
  }
  return {
    ...toArticleForFullContent(row),
    status: strOrNull(row.full_content_status) as "fetched" | "failed" | null,
    fullContentText: strOrNull(row.full_content_text),
    feedFetchesFullContent: bool(row.feed_fetches),
  };
}

/**
 * Stores the full content of a feed article, and forgets the translation of its content in the same
 * transaction: that translation is of what the feed delivered, and the full content is translated instead
 * the next time a reader asks. The translated title stays.
 */
export function saveFullContent(db: Database, id: number, content: { markdown: string; text: string; now: string }): void {
  transaction(db, () => {
    db.prepare(
      `UPDATE articles SET full_content = ?, full_content_text = ?, full_content_at = ?, full_content_status = 'fetched',
              full_content_error = NULL, full_content_error_detail = NULL
        WHERE id = ?`,
    ).run(content.markdown, content.text, content.now, id);
    deleteArticleTranslation(db, id);
  });
}

/**
 * Forgets the full content and the failures of a feed's unread articles, with the translations of their
 * content, which may be of the full content. They wait for full content again if their feed fetches it. Read
 * articles keep theirs, and every summary stays.
 */
export function forgetUnreadFullContent(db: Database, feedId: number): void {
  transaction(db, () => {
    db.prepare(
      `DELETE FROM article_translations WHERE article_id IN
         (SELECT id FROM articles WHERE origin = 'feed' AND feed_id = ? AND is_read = 0 AND full_content_status IS NOT NULL)`,
    ).run(feedId);
    db.prepare(
      `UPDATE articles SET full_content = NULL, full_content_text = NULL, full_content_at = NULL, full_content_status = NULL,
              full_content_error = NULL, full_content_error_detail = NULL
        WHERE origin = 'feed' AND feed_id = ? AND is_read = 0 AND full_content_status IS NOT NULL`,
    ).run(feedId);
  });
}

/** Records why the full content could not be had. The article then no longer waits for it. */
export function recordFullContentFailure(db: Database, id: number, failure: { reason: FullContentErrorReason; detail: string | null }): void {
  db.prepare("UPDATE articles SET full_content_status = 'failed', full_content_error = ?, full_content_error_detail = ? WHERE id = ?").run(
    failure.reason,
    failure.detail === null ? null : failure.detail.slice(0, 500),
    id,
  );
}

// ---- reading for the API and RSS ---------------------------------------------------------------

type CursorValue = [string, number];

/**
 * A cursor holds the time and id of the last article of a page and, for a list oldest first, by relevance or by
 * star time, that order; by relevance the time is `rank_at`, by star time `starred_at`. A cursor without an
 * order is of a list newest first, as every cursor was before lists had an order, or of a list whose order is
 * fixed.
 */
function encodeCursor(value: CursorValue, order: ListSort = "newest"): string {
  return Buffer.from(JSON.stringify(order === "newest" ? value : [...value, order])).toString("base64url");
}

/** Reads a cursor of a list in the given order, refusing one of a list in the other order. */
function decodeCursor(cursor: string, order: ListSort = "newest"): CursorValue {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    value = null;
  }
  if (
    Array.isArray(value) &&
    typeof value[0] === "string" &&
    typeof value[1] === "number" &&
    (value.length === 2 || (value.length === 3 && listSortSchema.safeParse(value[2]).success))
  ) {
    const given = (value[2] as ListSort | undefined) ?? "newest";
    if (given !== order) {
      throw new DomainError("invalid", `the cursor is of a list in the order ${given}, and the list asked for is in the order ${order}`, [
        { path: "cursor", message: "the cursor is of a list in another order" },
      ]);
    }
    return [value[0], value[1]];
  }
  throw new DomainError("invalid", "the cursor is not one this server issued", [{ path: "cursor", message: "invalid cursor" }]);
}

/** Refuses an order for a list whose order is fixed: the events by start, the recently read by read time. */
function refuseOrder(query: ArticleListQuery, list: string): void {
  if (query.order !== undefined) {
    throw new DomainError("invalid", `the order of ${list} cannot be chosen`, [{ path: "order", message: `not allowed with ${list}` }]);
  }
}

/** How far back the list of recently read articles goes: seven days of 24 hours, counted from now. */
export const RECENTLY_READ_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * True for a feed article of a feed that delivers little: one with at most `INFREQUENT_FEED_MAX` articles stored
 * since the start of the stats period, which is the one parameter. The same count as `recentArticleCount` of a feed.
 */
const ofInfrequentFeed = (alias: string) =>
  `${alias}.origin = 'feed' AND ${alias}.feed_id IN (SELECT f.id FROM feeds f WHERE (SELECT count(*) FROM articles r WHERE r.origin = 'feed' AND r.feed_id = f.id AND r.created_at >= ?) <= ${INFREQUENT_FEED_MAX})`;

/** The start of the period the articles of a feed are counted over, for `ofInfrequentFeed`. */
function feedStatsSince(now: string): string {
  return new Date(new Date(now).getTime() - FEED_STATS_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/** What narrows the article list, none of which the list of recently read articles is combined with. */
const NARROWING = ["category", "uncategorized", "infrequent", "origin", "feed", "kind", "unread", "starred", "starredStory", "minImportance"] as const;

/**
 * A page of the articles read in the last seven days, last read first, ended events included. What filters
 * hide and hidden duplicates are left out, as in the list over everything: a duplicate is read with its kept
 * article, which is listed instead.
 */
function listRecentlyRead(db: Database, query: ArticleListQuery, now: string): ArticleList {
  refuseOrder(query, "recentlyRead");
  const given = NARROWING.filter((name) => query[name] !== undefined);
  if (given.length > 0) {
    throw new DomainError(
      "invalid",
      "recentlyRead cannot be combined with another narrowing of the list",
      given.map((name) => ({ path: name, message: "not allowed with recentlyRead" })),
    );
  }
  const limit = query.limit ?? 50;
  const where = [
    "a.is_read = 1",
    "a.read_at IS NOT NULL",
    "a.read_at >= ?",
    `NOT ${hiddenByFilters("a")}`,
    `NOT ${hiddenDuplicate("a")}`,
  ];
  const params: Array<string | number> = [new Date(new Date(now).getTime() - RECENTLY_READ_MS).toISOString()];
  if (query.cursor !== undefined) {
    const [value, id] = decodeCursor(query.cursor);
    where.push("(a.read_at < ? OR (a.read_at = ? AND a.id < ?))");
    params.push(value, value, id);
  }
  const rows = db
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM articles a WHERE ${where.join(" AND ")} ORDER BY a.read_at DESC, a.id DESC LIMIT ?`)
    .all(...params, limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(toSummary),
    nextCursor: rows.length > limit && last ? encodeCursor([str(last.read_at), num(last.id)]) : null,
    asOf: now,
  };
}

/** How a list in an order other than by event start is sorted and paged: by which column, in which direction. */
const ORDERS: Record<ListSort, { column: string; direction: "ASC" | "DESC" }> = {
  newest: { column: "updated_at", direction: "DESC" },
  oldest: { column: "updated_at", direction: "ASC" },
  // By `rank_at`: the time moved later by the relevance. Its value changes only when the scores are worked out
  // again or the terms match differently, so a cursor keeps its place as any other does.
  relevance: { column: "rank_at", direction: "DESC" },
  starred: { column: "starred_at", direction: "DESC" },
};

/**
 * A page of articles, without events that have ended unless they are asked for. A list of events is ordered
 * by start time, soonest first; every other list by last update, newest first unless oldest first or relevance
 * is asked for. The starred articles may be ordered by star time instead, last starred first. The recently
 * read articles are a list of their own. `asOf` is `now`, when the list was read.
 */
export function listArticles(db: Database, query: ArticleListQuery, now: string): ArticleList {
  if (query.recentlyRead === "true") return listRecentlyRead(db, query, now);
  const limit = query.limit ?? 50;
  const byEventStart = query.kind === "event";
  if (byEventStart) refuseOrder(query, "kind=event");
  if (query.order === "starred" && query.starred !== "true") {
    throw new DomainError("invalid", "only the starred articles can be listed by star time", [
      { path: "order", message: "starred is allowed with starred=true only" },
    ]);
  }
  const sorting = ORDERS[query.order ?? "newest"];
  const before = sorting.direction === "DESC" ? "<" : ">";
  const params: Array<string | number> = [];
  // A feed article that filters hide is in no list.
  const where: string[] = [`NOT ${hiddenByFilters("a")}`];
  if (query.category !== undefined) {
    where.push("a.category_id = ?");
    params.push(query.category);
  }
  if (query.uncategorized === "true") where.push("a.origin = 'feed' AND a.category_id IS NULL");
  if (query.infrequent === "true") {
    where.push(ofInfrequentFeed("a"));
    params.push(feedStatsSince(now));
  }
  if (query.origin !== undefined) {
    where.push("a.origin = ?");
    params.push(query.origin);
  }
  if (query.feed !== undefined) {
    where.push("a.feed_id = ?");
    params.push(query.feed);
  }
  // A duplicate is listed with its own feed and among the starred, and nowhere else.
  if (query.feed === undefined && query.starred !== "true") where.push(`NOT ${hiddenDuplicate("a")}`);
  if (query.kind !== undefined) {
    where.push("a.kind = ?");
    params.push(query.kind);
  }
  if (query.unread !== undefined) where.push(`a.is_read = ${query.unread === "true" ? 0 : 1}`);
  if (query.starred !== undefined) where.push(`a.starred = ${query.starred === "true" ? 1 : 0}`);
  if (query.starredStory === "true") where.push(`(a.starred = 1 OR ${followsStarred("a")})`);
  if (query.minImportance !== undefined) {
    // Feed articles have no importance, so a lower bound leaves them out.
    where.push("a.importance >= ?");
    params.push(query.minImportance);
  }
  if (query.includeEnded !== "true") {
    where.push("(a.kind <> 'event' OR a.event_ends_at >= ?)");
    params.push(now);
  }
  if (query.cursor !== undefined) {
    const [value, id] = decodeCursor(query.cursor, query.order);
    where.push(
      byEventStart
        ? "(a.event_starts_at > ? OR (a.event_starts_at = ? AND a.id > ?))"
        : `(a.${sorting.column} ${before} ? OR (a.${sorting.column} = ? AND a.id ${before} ?))`,
    );
    params.push(value, value, id);
  }
  const order = byEventStart
    ? "a.event_starts_at ASC, a.id ASC"
    : `a.${sorting.column} ${sorting.direction}, a.id ${sorting.direction}`;
  const rows = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM articles a WHERE ${where.join(" AND ")}
       ORDER BY ${order} LIMIT ?`,
    )
    .all(...params, limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? encodeCursor([str(byEventStart ? last.event_starts_at : last[sorting.column]), num(last.id)], query.order)
      : null;
  return { items: page.map(toSummary), nextCursor, asOf: now };
}

/** A page of the articles `a` that meet `where`, newest first by the time lists sort by, as the article list pages. */
export function pageArticles(
  db: Database,
  where: string,
  params: Array<string | number>,
  query: { limit?: number; cursor?: string },
): ArticlePage {
  const limit = query.limit ?? 50;
  const conditions = [`(${where})`];
  const values = [...params];
  if (query.cursor !== undefined) {
    const [value, id] = decodeCursor(query.cursor);
    conditions.push("(a.updated_at < ? OR (a.updated_at = ? AND a.id < ?))");
    values.push(value, value, id);
  }
  const rows = db
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM articles a WHERE ${conditions.join(" AND ")} ORDER BY a.updated_at DESC, a.id DESC LIMIT ?`)
    .all(...values, limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { items: page.map(toSummary), nextCursor: rows.length > limit && last ? encodeCursor([str(last.updated_at), num(last.id)]) : null };
}

/** A term as an FTS5 phrase: in double quotes, a quote in it doubled, so that no sign or word is an operator. */
function ftsPhrase(term: string): string {
  return `"${term.replaceAll('"', '""')}"`;
}

/** A term as a LIKE pattern for a part of the text, its wildcards and the escape character escaped. */
function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * Which articles `a` a search finds, with the terms it matched: the condition the results are read with, and
 * the unread count of a saved search is counted with. Terms of three or more characters use the trigram
 * index; shorter ones are matched with LIKE against the same text.
 */
function searchConditions(query: Pick<ArticleSearchQuery, "q" | "category" | "feed" | "unread" | "starred">): {
  terms: string[];
  where: string;
  params: Array<string | number>;
} {
  const text = textConditions(query.q);
  const rest = listConditions(query);
  return { terms: text.terms, where: [...text.where, ...rest.where].join(" AND "), params: [...text.params, ...rest.params] };
}

/** The part of a search that reads the search index only: which articles `a` have every term of the query. */
function textConditions(q: string): { terms: string[]; where: string[]; params: string[] } {
  const terms = parseSearchTerms(q);
  const long = terms.filter((term) => charCount(term) > SHORT_TERM_CHARS);
  const short = terms.filter((term) => charCount(term) <= SHORT_TERM_CHARS);
  const where: string[] = [];
  const params: string[] = [];
  if (long.length > 0) {
    where.push("a.id IN (SELECT rowid FROM article_search WHERE article_search MATCH ?)");
    params.push(long.map(ftsPhrase).join(" "));
  }
  for (const term of short) {
    where.push("(SELECT s.text FROM article_search s WHERE s.rowid = a.id) LIKE ? ESCAPE '\\'");
    params.push(likePattern(term));
  }
  return { terms, where, params };
}

/** The part of a search that reads the articles themselves: what is hidden, the scope, and the flags asked for. */
function listConditions(query: Pick<ArticleSearchQuery, "category" | "feed" | "unread" | "starred">): { where: string[]; params: number[] } {
  const where: string[] = [];
  const params: number[] = [];
  where.push(`NOT ${hiddenByFilters("a")}`);
  // A duplicate is found with its own feed and among the starred, as it is listed.
  if (query.feed === undefined && query.starred !== "true") where.push(`NOT ${hiddenDuplicate("a")}`);
  if (query.category !== undefined) {
    where.push("a.category_id = ?");
    params.push(query.category);
  }
  if (query.feed !== undefined) {
    where.push("a.feed_id = ?");
    params.push(query.feed);
  }
  if (query.unread === "true") where.push("a.is_read = 0");
  if (query.starred === "true") where.push("a.starred = 1");
  return { where, params };
}

/**
 * A page of the articles that have every term of the query, newest first by last update, generated and
 * delivered alike, read ones and ended events included. Terms of three or more characters use the trigram
 * index; shorter ones are matched with LIKE against the same text. What filters hide is left out, and so are
 * hidden duplicates unless a feed is named or only starred articles are asked for, as in the article list.
 * Starred articles are found newest first by last update too. Each article comes with an excerpt, taken
 * from the reader's notes when no field of the article has the terms. The index holds the highlighted texts
 * and notes of every article, so they are matched like the fields.
 * `asOf` is `now`, when the result was read, as in the article list.
 */
export function searchArticles(db: Database, query: ArticleSearchQuery, now: string = new Date().toISOString()): ArticleSearchResult {
  const { terms, where, params } = searchConditions(query);
  const page = pageArticles(db, where, params, query);
  const ids = page.items.map((item) => item.id);
  const fields = new Map(
    db
      .prepare(
        `SELECT id, origin, summary, auto_summary, body, content_text, impact, event_venue FROM articles
          WHERE id IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(ids))
      .map((row) => [num(row.id), row] as const),
  );
  // The notes of every article of the page in one query: the note on the whole article first, then those on
  // highlights in the order they were made.
  const notes = new Map<number, string[]>();
  for (const row of db
    .prepare(
      `SELECT article_id, note FROM annotations
        WHERE article_id IN (SELECT value FROM json_each(?)) AND note IS NOT NULL
        ORDER BY article_id, kind = 'highlight', created_at, id`,
    )
    .all(JSON.stringify(ids))) {
    const list = notes.get(num(row.article_id)) ?? [];
    list.push(str(row.note));
    notes.set(num(row.article_id), list);
  }
  const items = page.items.map((item): ArticleSearchHit => {
    const row = fields.get(item.id)!;
    const excerpt = searchExcerpt(
      {
        summary: str(row.summary),
        autoSummary: strOrNull(row.auto_summary),
        body: searchBody({ origin: str(row.origin), body: str(row.body), contentText: str(row.content_text) }),
        impact: strOrNull(row.impact),
        venue: strOrNull(row.event_venue),
        notes: notes.get(item.id) ?? [],
      },
      terms,
    );
    return { ...item, ...excerpt };
  });
  return { items, nextCursor: page.nextCursor, asOf: now, terms };
}

/**
 * Marks read, at the given time, the unread hidden duplicates of the given kept articles, and returns them.
 * A duplicate that filters hide stays unread, as "mark all as read" leaves such articles. Never the other way
 * round: reading a duplicate, or putting the kept article back to unread, changes nothing else.
 */
function readDuplicatesOf(db: Database, keptIds: number[], now: string): number[] {
  if (keptIds.length === 0) return [];
  return db
    .prepare(
      `UPDATE articles AS d SET is_read = 1, read_at = ?
        WHERE d.duplicate_of IN (SELECT value FROM json_each(?)) AND d.is_read = 0
          AND ${hiddenDuplicate("d")} AND NOT ${hiddenByFilters("d")}
        RETURNING id`,
    )
    .all(now, JSON.stringify(keptIds))
    .map((row) => num(row.id));
}

/**
 * Changes whether an article is read or starred. An article that becomes read records `now` as its read time;
 * one that was read already keeps its time, and one put back to unread loses it. Stars keep their time the same
 * way: given now, kept when given again, lost when taken away. Marking a generated article as a
 * miss marks it read too, unless the same patch says whether it is read; taking the mark away leaves that alone.
 * Stopping the follow-ups of a generated article, or taking that back, leaves whether it is read alone.
 */
export function setArticleFlags(db: Database, id: number, patch: ArticleUpdate, now: string): Article {
  const article = getArticle(db, id);
  if (article.origin !== "generated") {
    const refused = [
      ...(patch.missed !== undefined ? [{ path: "missed", message: "only a generated article can be marked as a miss" }] : []),
      ...(patch.followUpsStopped !== undefined
        ? [{ path: "followUpsStopped", message: "only a generated article can have its follow-ups stopped" }]
        : []),
    ];
    if (refused.length > 0) {
      throw new DomainError(
        "invalid",
        `article ${id} is not a generated article`,
        refused.map((issue) => ({ ...issue, code: "not_allowed" as const })),
      );
    }
  }
  transaction(db, () => {
    if (patch.missed === true) markMissed(db, id, now);
    if (patch.missed === false) unmarkMissed(db, id);
    if (patch.followUpsStopped !== undefined) {
      db.prepare("UPDATE articles SET follow_ups_stopped = ? WHERE id = ?").run(patch.followUpsStopped ? 1 : 0, id);
    }
    const isRead = patch.isRead ?? (patch.missed === true ? true : undefined);
    if (isRead !== undefined) {
      const changed = num(
        db
          .prepare("UPDATE articles SET is_read = ?, read_at = ? WHERE id = ? AND is_read <> ?")
          .run(isRead ? 1 : 0, isRead ? now : null, id, isRead ? 1 : 0).changes,
      );
      if (isRead && changed > 0) readDuplicatesOf(db, [id], now);
    }
    if (patch.starred === true) {
      db.prepare("UPDATE articles SET starred = 1, starred_at = CASE WHEN starred = 1 THEN starred_at ELSE ? END WHERE id = ?").run(now, id);
    }
    if (patch.starred === false) db.prepare("UPDATE articles SET starred = 0, starred_at = NULL WHERE id = ?").run(id);
  });
  return getArticle(db, id);
}

/**
 * Marks as read, at `now`, the unread articles last updated before the given time, and returns which ones
 * changed: the hidden duplicates of those articles too, wherever they are.
 */
export function markArticlesRead(
  db: Database,
  filter: { categoryId?: number; uncategorized?: boolean; infrequent?: boolean; origin?: Origin; feedId?: number; minImportance?: number; before: string },
  now: string,
): number[] {
  // What filters hide is in no list, so it is not marked either: it comes back unread when the filter goes. An
  // event that has ended is in no list either, and stays out of the unread counts already.
  const where = ["is_read = 0", "updated_at < ?", `NOT ${hiddenByFilters("articles")}`, "(kind <> 'event' OR event_ends_at >= ?)"];
  const params: Array<string | number> = [new Date(filter.before).toISOString(), now];
  if (filter.categoryId !== undefined) {
    where.push("category_id = ?");
    params.push(filter.categoryId);
  }
  if (filter.uncategorized) where.push("origin = 'feed' AND category_id IS NULL");
  if (filter.infrequent) {
    where.push(ofInfrequentFeed("articles"));
    params.push(feedStatsSince(now));
  }
  if (filter.origin !== undefined) {
    where.push("origin = ?");
    params.push(filter.origin);
  }
  if (filter.feedId !== undefined) {
    where.push("feed_id = ?");
    params.push(filter.feedId);
  }
  if (filter.minImportance !== undefined) {
    where.push("importance >= ?");
    params.push(filter.minImportance);
  }
  return transaction(db, () => {
    const marked = db
      .prepare(`UPDATE articles SET is_read = 1, read_at = ? WHERE ${where.join(" AND ")} RETURNING id`)
      .all(now, ...params)
      .map((row) => num(row.id));
    return [...marked, ...readDuplicatesOf(db, marked, now)].sort((a, b) => a - b);
  });
}

/**
 * Marks as read, at `now`, the unread articles of a period as a digest of that period takes them: generated
 * articles created or revised in it, and feed articles stored in it. One that was revised after the period stays
 * unread, as its follow-up is not in the digest. What filters hide, an event that has ended and every article of
 * a disabled category are left as they are, as no list shows them. Returns which ones changed, the hidden
 * duplicates of those articles too.
 */
export function markPeriodArticlesRead(db: Database, period: { start: string; end: string }, now: string): number[] {
  return transaction(db, () => {
    const marked = db
      .prepare(
        `UPDATE articles SET is_read = 1, read_at = ?
          WHERE is_read = 0
            AND ((origin = 'generated' AND updated_at > ? AND updated_at <= ?) OR (origin = 'feed' AND created_at > ? AND created_at <= ?))
            AND (category_id IS NULL OR EXISTS (SELECT 1 FROM categories c WHERE c.id = articles.category_id AND c.enabled = 1))
            AND NOT ${hiddenByFilters("articles")} AND (kind <> 'event' OR event_ends_at >= ?)
          RETURNING id`,
      )
      .all(now, period.start, period.end, period.start, period.end, now)
      .map((row) => num(row.id));
    return [...marked, ...readDuplicatesOf(db, marked, now)].sort((a, b) => a - b);
  });
}

/**
 * Marks as read, at `now`, the named articles that a screen showed: each one only while it is unread and not
 * updated after the version shown, so a follow-up that came in since stays unread. An article that is gone is
 * skipped. What filters hide is not checked, as with one article: the screen showed it. Returns which ones
 * changed, the hidden duplicates of those articles too.
 */
export function markSeenArticlesRead(db: Database, seen: SeenArticle[], now: string): number[] {
  const statement = db.prepare("UPDATE articles SET is_read = 1, read_at = ? WHERE id = ? AND is_read = 0 AND updated_at <= ? RETURNING id");
  return transaction(db, () => {
    const marked = seen.flatMap((article) =>
      statement.all(now, article.id, new Date(article.updatedAt).toISOString()).map((row) => num(row.id)),
    );
    return [...marked, ...readDuplicatesOf(db, marked, now)].sort((a, b) => a - b);
  });
}

/**
 * Records that a reader opened the article: its body was shown. The first time is kept; read and unread stay as
 * they are. Returns the open time.
 */
export function recordArticleOpened(db: Database, id: number, now: string): string {
  const row = db.prepare("UPDATE articles SET opened_at = coalesce(opened_at, ?) WHERE id = ? RETURNING opened_at").get(now, id);
  if (!row) throw notFound("article", id);
  return str(row.opened_at);
}

/** Puts the named articles back to unread, without their read times. Returns how many changed. */
export function markArticlesUnread(db: Database, ids: number[]): number {
  const statement = db.prepare("UPDATE articles SET is_read = 0, read_at = NULL WHERE id = ? AND is_read = 1");
  let changed = 0;
  for (const id of ids) changed += num(statement.run(id).changes);
  return changed;
}

/**
 * Unread and starred totals, and per category the unread count and the number of articles. Feed articles
 * count towards their category; the generated ones are also counted on their own, and so is every feed.
 */
export function getCounts(db: Database, now: string): Counts {
  // One pass over the narrow index `articles_counts`; the totals are added up here.
  const groups = db
    .prepare(
      `SELECT category_id, feed_id, origin,
              count(*) AS total,
              sum(starred) AS starred,
              sum(is_read = 0 AND (kind <> 'event' OR event_ends_at >= ?)) AS unread,
              sum(${hiddenDuplicate("articles")}) AS duplicates,
              sum(${hiddenDuplicate("articles")} AND is_read = 0 AND (kind <> 'event' OR event_ends_at >= ?)) AS unread_duplicates
         FROM articles WHERE NOT ${hiddenByFilters("articles")}
        GROUP BY category_id, feed_id, origin`,
    )
    .all(now, now);
  const categories = new Map(
    db
      .prepare("SELECT id FROM categories ORDER BY id")
      .all()
      .map((row): [number, Counts["categories"][number]] => [num(row.id), { categoryId: num(row.id), unread: 0, total: 0, generatedUnread: 0, generatedTotal: 0 }]),
  );
  const feeds = new Map(
    db
      .prepare("SELECT id FROM feeds ORDER BY id")
      .all()
      .map((row): [number, Counts["feeds"][number]] => [num(row.id), { feedId: num(row.id), unread: 0 }]),
  );
  const infrequent = new Set(
    db
      .prepare(
        `SELECT f.id FROM feeds f
          WHERE (SELECT count(*) FROM articles r WHERE r.origin = 'feed' AND r.feed_id = f.id AND r.created_at >= ?) <= ${INFREQUENT_FEED_MAX}`,
      )
      .all(feedStatsSince(now))
      .map((row) => num(row.id)),
  );
  const counts: Counts = { unread: 0, starred: 0, generatedUnread: 0, uncategorizedUnread: 0, infrequentUnread: 0, categories: [], feeds: [], savedSearches: [] };
  for (const row of groups) {
    // A hidden duplicate counts for its own feed and among the starred only. Generated articles have none.
    const unread = num(row.unread) - num(row.unread_duplicates);
    const generated = str(row.origin) === "generated";
    counts.unread += unread;
    counts.starred += num(row.starred);
    if (generated) counts.generatedUnread += unread;
    const category = row.category_id === null ? undefined : categories.get(num(row.category_id));
    if (category) {
      category.unread += unread;
      category.total += num(row.total) - num(row.duplicates);
      if (generated) {
        category.generatedUnread += unread;
        category.generatedTotal += num(row.total);
      }
    } else if (!generated) {
      counts.uncategorizedUnread += unread;
    }
    const feed = row.feed_id === null ? undefined : feeds.get(num(row.feed_id));
    if (feed) feed.unread += num(row.unread);
    // As the list shows them: without the hidden duplicates.
    if (feed && !generated && infrequent.has(feed.feedId)) counts.infrequentUnread += unread;
  }
  counts.categories = [...categories.values()];
  counts.feeds = [...feeds.values()];
  counts.savedSearches = countSavedSearches(db);
  return counts;
}

/** What a connection remembers of the saved searches between two counts. */
interface SearchMatchCache {
  /** Goes up with every change this connection makes to what the search index holds. */
  changes: number;
  /** Per saved search, the articles that have every term of its query, and what they were read from. */
  matches: Map<number, { query: string; changes: number; dataVersion: number; ids: string }>;
}
const searchMatchCaches = new WeakMap<Database, SearchMatchCache>();

/** The tables and changes that rewrite a row of the search index, as the triggers of the index name them. */
const SEARCH_INDEX_CHANGES = [
  ["article_insert", "AFTER INSERT ON articles"],
  ["article_update", "AFTER UPDATE OF origin, title, translated_title, summary, auto_summary, body, content_text, impact, event_venue ON articles"],
  ["article_delete", "AFTER DELETE ON articles"],
  ["annotation_insert", "AFTER INSERT ON annotations"],
  ["annotation_update", "AFTER UPDATE OF quote, note ON annotations"],
  ["annotation_delete", "AFTER DELETE ON annotations"],
] as const;

/**
 * The cache of the connection, with the triggers that tell it of a change to the search index. The triggers are
 * temporary: they belong to this connection and hear its changes only. What another connection commits shows
 * in `PRAGMA data_version`. A change that is rolled back is heard too, and only costs a search more.
 */
function searchMatchCache(db: Database): SearchMatchCache {
  let cache = searchMatchCaches.get(db);
  if (!cache) {
    const created: SearchMatchCache = { changes: 0, matches: new Map() };
    db.function("sn_search_index_changed", () => {
      created.changes += 1;
      return 0;
    });
    searchMatchCaches.set(db, (cache = created));
  }
  // Dropping a table drops its triggers. Without them nothing kept can be trusted.
  const hooked = db.prepare("SELECT count(*) AS n FROM temp.sqlite_master WHERE type = 'trigger' AND name LIKE 'sn_search_index_changed_%'").get();
  if (num(hooked?.n ?? 0) < SEARCH_INDEX_CHANGES.length) {
    for (const [name, change] of SEARCH_INDEX_CHANGES) {
      db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS sn_search_index_changed_${name} ${change} BEGIN SELECT sn_search_index_changed(); END`);
    }
    cache.changes += 1;
  }
  return cache;
}

/**
 * Per saved search, how many results it has opened unread only: the conditions of the search itself, so that
 * the count and the list agree, ended events included.
 *
 * Which articles have the terms of a search is read from the search index once and kept until the index changes:
 * that is the slow part, and it does not depend on what is read, starred or hidden. The count itself is taken
 * anew every time, over the articles kept. Inside a transaction nothing is kept: it may be rolled back.
 */
function countSavedSearches(db: Database): Counts["savedSearches"] {
  const rows = db.prepare("SELECT id, query, category_id, feed_id FROM saved_searches ORDER BY position, id").all();
  if (rows.length === 0) return [];
  const cache = searchMatchCache(db);
  const dataVersion = num(db.prepare("PRAGMA data_version").get()?.data_version ?? 0);
  const listed = new Set(rows.map((row) => num(row.id)));
  for (const id of cache.matches.keys()) if (!listed.has(id)) cache.matches.delete(id);
  return rows.map((row) => {
    const id = num(row.id);
    const query = str(row.query);
    const category = numOrNull(row.category_id);
    const feed = numOrNull(row.feed_id);
    const text = textConditions(query);
    const rest = listConditions({ ...(category !== null ? { category } : {}), ...(feed !== null ? { feed } : {}), unread: "true" });
    // A query without a term finds every article: there is nothing to keep.
    if (text.where.length === 0 || db.isTransaction) {
      const counted = db.prepare(`SELECT count(*) AS n FROM articles a WHERE ${[...text.where, ...rest.where].join(" AND ")}`).get(...text.params, ...rest.params);
      return { id, unread: num(counted?.n ?? 0) };
    }
    let kept = cache.matches.get(id);
    if (!kept || kept.query !== query || kept.changes !== cache.changes || kept.dataVersion !== dataVersion) {
      const found = db.prepare(`SELECT json_group_array(a.id) AS ids FROM articles a WHERE ${text.where.join(" AND ")}`).get(...text.params);
      kept = { query, changes: cache.changes, dataVersion, ids: str(found?.ids ?? "[]") };
      cache.matches.set(id, kept);
    }
    const counted = db
      .prepare(`SELECT count(*) AS n FROM articles a WHERE a.id IN (SELECT value FROM json_each(?)) AND ${rest.where.join(" AND ")}`)
      .get(kept.ids, ...rest.params);
    return { id, unread: num(counted?.n ?? 0) };
  });
}

/** The newest articles for a feed, events that have ended left out. `categoryId` null means every enabled category. */
export function listFeedArticles(db: Database, filter: { categoryId: number | null; now: string; limit: number }): Article[] {
  const scope =
    filter.categoryId === null
      ? "a.category_id IN (SELECT id FROM categories WHERE enabled = 1)"
      : "a.category_id = ?";
  const params: Array<string | number> = filter.categoryId === null ? [] : [filter.categoryId];
  return db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM articles a
        WHERE a.${GENERATED} AND ${scope} AND (a.kind <> 'event' OR a.event_ends_at >= ?)
        ORDER BY a.updated_at DESC, a.id DESC LIMIT ?`,
    )
    .all(...params, filter.now, filter.limit)
    .map((row) => toArticle(db, row));
}

/** Removes generated articles without a star or an annotation that were last updated before the given time. */
export function deleteUnstarredArticlesBefore(db: Database, before: string): number {
  return num(db.prepare(`DELETE FROM articles WHERE ${GENERATED} AND NOT ${keptByReader("articles")} AND updated_at < ?`).run(before).changes);
}

/** Removes feed articles without a star or an annotation whose sort time lies before the given time. */
export function deleteUnstarredFeedArticlesBefore(db: Database, before: string): number {
  return num(db.prepare(`DELETE FROM articles WHERE origin = 'feed' AND NOT ${keptByReader("articles")} AND updated_at < ?`).run(before).changes);
}
