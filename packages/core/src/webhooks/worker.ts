import { createHmac } from "node:crypto";
import type { WebhookStatus } from "../api.ts";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/database.ts";
import {
  giveUpWaitingWebhooks,
  nextWebhookDelivery,
  purgeWebhookDeliveries,
  recordWebhookDelivered,
  recordWebhookFailure,
  webhookStatus,
  WEBHOOK_STALE_MS,
  type WebhookArticle,
} from "../db/webhooks.ts";

// Sends the feed articles a rule asked for to the one address of the configuration file. The address is the
// operator's own choice, written in config.yaml on the server: it cannot be set through the API, so that a
// token alone never decides where the server sends requests. No model is involved.

/** Where the articles go. */
export interface WebhookDestination {
  url: string;
  /** Signs each request when set. Never logged, stored or answered. */
  secret: string | null;
}

export interface WebhookWorkerDeps {
  db: Database;
  clock: Clock;
  /** Null on a server without `webhook.url`: nothing is sent, and what rules ask for is given up. */
  destination: WebhookDestination | null;
  userAgent: string;
  timeoutMs?: number;
  /** Replaces the network in tests. */
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

/** The name of the event in the body and in `X-Smarternews-Event`. */
export const WEBHOOK_EVENT = "rule.matched";

/** The body sent for an article, as text: the signature is made of exactly these bytes. */
export function webhookBody(article: WebhookArticle, sentAt: string): string {
  return JSON.stringify({ event: WEBHOOK_EVENT, sentAt, article });
}

/** The value of `X-Smarternews-Signature`: the HMAC-SHA256 of the body under the secret, in hex. */
export function webhookSignature(secret: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export class WebhookWorker {
  readonly #deps: WebhookWorkerDeps;
  #tail: Promise<void> = Promise.resolve();
  #queued = false;
  #timer: NodeJS.Timeout | undefined;

  constructor(deps: WebhookWorkerDeps) {
    this.#deps = deps;
  }

  /** How the webhook stands, for the screens: the host only, never the whole address or the secret. */
  status(): WebhookStatus {
    const { destination, db } = this.#deps;
    return webhookStatus(db, destination === null ? null : { host: new URL(destination.url).host, signed: destination.secret !== null });
  }

  /** Sends what is due, one article after the other. A look already waiting covers a second request. */
  tick(): void {
    if (this.#queued) return;
    this.#queued = true;
    this.#tail = this.#tail
      .then(() => {
        this.#queued = false;
        return this.#drain();
      })
      .catch((error: unknown) => (this.#deps.log ?? console.error)(`webhook worker: ${String(error)}`));
  }

  /** Settles once nothing is being sent. For tests. */
  idle(): Promise<void> {
    return this.#tail;
  }

  /** Looks for what is due every `intervalMs`. */
  start(intervalMs = 30_000): void {
    this.tick();
    this.#timer = setInterval(() => this.tick(), intervalMs);
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  async #drain(): Promise<void> {
    const { db, clock, destination } = this.#deps;
    purgeWebhookDeliveries(db, clock().toISOString());
    if (destination === null) {
      giveUpWaitingWebhooks(db, "not configured");
      return;
    }
    for (;;) {
      const now = clock();
      const due = nextWebhookDelivery(db, now.toISOString());
      if (!due) return;
      if (now.getTime() - new Date(due.requestedAt).getTime() > WEBHOOK_STALE_MS) {
        recordWebhookFailure(db, due.article.id, now.toISOString(), "too old to send", { giveUp: true });
        continue;
      }
      const failure = await this.#send(destination, due.article, now.toISOString());
      const after = clock().toISOString();
      if (failure === null) recordWebhookDelivered(db, due.article.id, after);
      else recordWebhookFailure(db, due.article.id, after, failure);
    }
  }

  /** One request. Null when the receiver answered 2xx; otherwise why not, without anything the receiver said. */
  async #send(destination: WebhookDestination, article: WebhookArticle, sentAt: string): Promise<string | null> {
    const body = webhookBody(article, sentAt);
    try {
      const response = await (this.#deps.fetchImpl ?? fetch)(destination.url, {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "user-agent": this.#deps.userAgent,
          "x-smarternews-event": WEBHOOK_EVENT,
          "x-smarternews-delivery": String(article.id),
          ...(destination.secret === null ? {} : { "x-smarternews-signature": webhookSignature(destination.secret, body) }),
        },
        // A redirect is not followed: the request goes to the address of the configuration file and nowhere else.
        redirect: "manual",
        signal: AbortSignal.timeout(this.#deps.timeoutMs ?? 10_000),
      });
      // The answer's content is not read: it is the receiver's business.
      await response.body?.cancel().catch(() => {});
      if (response.status >= 200 && response.status < 300) return null;
      return response.status >= 300 && response.status < 400 ? `redirect (HTTP status ${response.status}) not followed` : `HTTP status ${response.status}`;
    } catch (error) {
      return error instanceof Error && error.name === "TimeoutError" ? "timed out" : "could not connect";
    }
  }
}
