// Whether the providers answer, worked out from the records of the model calls each time it is asked. No model is
// called, and nothing is stored.
import type { ProviderFailing } from "../api.ts";
import type { Database } from "../db/database.ts";
import { num, str, strOrNull } from "../db/rows.ts";

/** How many calls in a row must end without an answer before a provider counts as failing. */
export const PROVIDER_FAILURE_STREAK = 3;

/**
 * A call the provider answered: one that succeeded, or one whose answer did not fit the schema. An answer that does
 * not fit says something about the model or the prompt, not that the provider is out of reach.
 */
const ANSWERED = "(ok = 1 OR error LIKE 'invalid output:%')";

/**
 * What is wrong with the provider, or null while nothing is: its latest calls, three or more, all ended without an
 * answer. It lasts until the provider answers a call again.
 */
export function providerFailing(db: Database, provider: string): ProviderFailing | null {
  const answered = num(db.prepare(`SELECT coalesce(max(id), 0) AS id FROM llm_calls WHERE provider = ? AND ${ANSWERED}`).get(provider)!.id);
  const streak = db
    .prepare("SELECT count(*) AS calls, min(created_at) AS since, max(id) AS last FROM llm_calls WHERE provider = ? AND id > ?")
    .get(provider, answered)!;
  const calls = num(streak.calls);
  if (calls < PROVIDER_FAILURE_STREAK) return null;
  const last = db.prepare("SELECT error, created_at FROM llm_calls WHERE id = ?").get(num(streak.last))!;
  return { calls, since: str(streak.since), lastAt: str(last.created_at), message: strOrNull(last.error) ?? "" };
}

/** True when any of the providers is failing. */
export function anyProviderFailing(db: Database, providers: Iterable<string>): boolean {
  for (const provider of providers) if (providerFailing(db, provider) !== null) return true;
  return false;
}

/**
 * The latest attempt to make a digest that failed with no digest made since: when, and what the provider said. Null
 * when the latest call for a digest was answered, or a digest was made after it.
 */
export function lastDigestFailure(db: Database): { at: string; message: string } | null {
  const call = db.prepare("SELECT ok, error, created_at FROM llm_calls WHERE task = 'digest' ORDER BY id DESC LIMIT 1").get();
  if (!call || num(call.ok) === 1) return null;
  const at = str(call.created_at);
  if (db.prepare("SELECT 1 FROM digests WHERE created_at >= ? LIMIT 1").get(at)) return null;
  return { at, message: strOrNull(call.error) ?? "" };
}
