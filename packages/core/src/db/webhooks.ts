import { WEBHOOK_MAX_ATTEMPTS, type WebhookDelivery, type WebhookStatus } from "../api.ts";
import type { Database } from "./database.ts";
import { num, str, strOrNull, type Row } from "./rows.ts";

// What rules asked to send to the webhook, and what became of it. A rule only asks here; the worker of the
// webhook sends, so that storing an article never waits for another server. No model is involved.

const MINUTE = 60_000;
/** How long after a failed attempt the next one is made: after the first, the second and the third. */
const RETRY_AFTER_MS = [1 * MINUTE, 5 * MINUTE, 30 * MINUTE];
/** How long a row is kept after it was asked for. */
export const WEBHOOK_KEEP_MS = 7 * 24 * 60 * MINUTE;
/** A request older than this is not sent any more: what it tells is no longer news to the receiver. */
export const WEBHOOK_STALE_MS = 24 * 60 * MINUTE;
/** The characters of the article's text that go with it. */
export const WEBHOOK_EXCERPT_CHARS = 500;

/** Asks to send the article, once: an article asked for already keeps its row. */
export function requestWebhookDelivery(db: Database, articleId: number, now: string): void {
  db.prepare("INSERT OR IGNORE INTO webhook_deliveries (article_id, requested_at, next_attempt_at) VALUES (?, ?, ?)").run(articleId, now, now);
}

/** What is sent about an article. */
export interface WebhookArticle {
  id: number;
  title: string;
  url: string | null;
  author: string | null;
  publishedAt: string;
  /** The start of the article's text as the feed delivered it, without markup. */
  excerpt: string;
  feed: { id: number; title: string; url: string };
  categoryId: number | null;
}

/** The article whose sending is due first, with how often it was tried. Null when none is due. */
export function nextWebhookDelivery(db: Database, now: string): { article: WebhookArticle; attempts: number; requestedAt: string } | null {
  const row = db
    .prepare(
      `SELECT d.attempts, d.requested_at, a.id, a.title, a.author, a.first_published_at, a.content_text, a.category_id,
              f.id AS feed_id, f.title AS feed_title, f.url AS feed_url,
              (SELECT url FROM article_refs r WHERE r.article_id = a.id ORDER BY r.position LIMIT 1) AS url
         FROM webhook_deliveries d JOIN articles a ON a.id = d.article_id JOIN feeds f ON f.id = a.feed_id
        WHERE d.next_attempt_at IS NOT NULL AND d.next_attempt_at <= ?
        ORDER BY d.next_attempt_at, d.article_id LIMIT 1`,
    )
    .get(now);
  if (!row) return null;
  return {
    attempts: num(row.attempts),
    requestedAt: str(row.requested_at),
    article: {
      id: num(row.id),
      title: str(row.title),
      url: strOrNull(row.url),
      author: strOrNull(row.author),
      publishedAt: str(row.first_published_at),
      excerpt: [...str(row.content_text)].slice(0, WEBHOOK_EXCERPT_CHARS).join(""),
      feed: { id: num(row.feed_id), title: str(row.feed_title), url: str(row.feed_url) },
      categoryId: row.category_id === null ? null : num(row.category_id),
    },
  };
}

export function recordWebhookDelivered(db: Database, articleId: number, now: string): void {
  db.prepare("UPDATE webhook_deliveries SET attempts = attempts + 1, delivered_at = ?, next_attempt_at = NULL, last_error = NULL WHERE article_id = ?").run(now, articleId);
}

/**
 * Records a failed attempt. It is tried again later until `WEBHOOK_MAX_ATTEMPTS` attempts were made; with
 * `giveUp` it is not tried again whatever the count.
 */
export function recordWebhookFailure(db: Database, articleId: number, now: string, error: string, options: { giveUp?: boolean } = {}): void {
  const row = db.prepare("SELECT attempts FROM webhook_deliveries WHERE article_id = ?").get(articleId);
  if (!row) return;
  const attempts = num(row.attempts) + 1;
  const wait = options.giveUp || attempts >= WEBHOOK_MAX_ATTEMPTS ? undefined : RETRY_AFTER_MS[attempts - 1];
  const next = wait === undefined ? null : new Date(new Date(now).getTime() + wait).toISOString();
  db.prepare("UPDATE webhook_deliveries SET attempts = ?, next_attempt_at = ?, last_error = ? WHERE article_id = ?").run(attempts, next, error.slice(0, 200), articleId);
}

/** Gives up, without an attempt, every request that still waits: said of a server without a webhook. */
export function giveUpWaitingWebhooks(db: Database, error: string): number {
  return num(db.prepare("UPDATE webhook_deliveries SET next_attempt_at = NULL, last_error = ? WHERE next_attempt_at IS NOT NULL").run(error).changes);
}

/** Forgets the rows asked for more than `WEBHOOK_KEEP_MS` ago. */
export function purgeWebhookDeliveries(db: Database, now: string): void {
  db.prepare("DELETE FROM webhook_deliveries WHERE requested_at < ?").run(new Date(new Date(now).getTime() - WEBHOOK_KEEP_MS).toISOString());
}

function toDelivery(row: Row): WebhookDelivery {
  const deliveredAt = strOrNull(row.delivered_at);
  return {
    articleId: num(row.article_id),
    title: str(row.title),
    requestedAt: str(row.requested_at),
    attempts: num(row.attempts),
    state: deliveredAt !== null ? "delivered" : row.next_attempt_at === null ? "failed" : "waiting",
    deliveredAt,
    lastError: strOrNull(row.last_error),
  };
}

/** How the webhook stands: what waits, what was given up, and the latest requests. */
export function webhookStatus(db: Database, destination: { host: string; signed: boolean } | null, limit = 20): WebhookStatus {
  const counts = db
    .prepare(
      `SELECT coalesce(sum(next_attempt_at IS NOT NULL), 0) AS waiting,
              coalesce(sum(next_attempt_at IS NULL AND delivered_at IS NULL), 0) AS failed
         FROM webhook_deliveries`,
    )
    .get()!;
  const recent = db
    .prepare(
      `SELECT d.*, a.title FROM webhook_deliveries d JOIN articles a ON a.id = d.article_id
        ORDER BY d.requested_at DESC, d.article_id DESC LIMIT ?`,
    )
    .all(limit)
    .map(toDelivery);
  return {
    configured: destination !== null,
    host: destination?.host ?? null,
    signed: destination?.signed ?? false,
    waiting: num(counts.waiting),
    failed: num(counts.failed),
    recent,
  };
}
