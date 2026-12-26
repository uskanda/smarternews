import { describe, expect, it } from "vitest";
import { createTestDb } from "../testing/db.ts";
import { lastDigestFailure, providerFailing } from "./health.ts";

function setup() {
  const db = createTestDb();
  let minute = 0;
  const call = (provider: string, error: string | null, task = "judge") => {
    minute += 1;
    const at = `2026-03-01T10:${String(minute).padStart(2, "0")}:00.000Z`;
    db.prepare("INSERT INTO llm_calls (task, provider, duration_ms, ok, error, created_at) VALUES (?, ?, 1, ?, ?, ?)").run(task, provider, error === null ? 1 : 0, error, at);
    return at;
  };
  return { db, call };
}

describe("providerFailing", () => {
  it("is null while fewer than three calls in a row failed", () => {
    const { db, call } = setup();
    call("main", "HTTP status 401");
    call("main", "HTTP status 401");
    expect(providerFailing(db, "main")).toBeNull();
  });

  it("gives the streak, its first and last time and the last message once three failed", () => {
    const { db, call } = setup();
    call("main", null);
    const first = call("main", "timed out after 1000 ms");
    call("main", "HTTP status 500");
    const last = call("main", "HTTP status 401");
    expect(providerFailing(db, "main")).toEqual({ calls: 3, since: first, lastAt: last, message: "HTTP status 401" });
  });

  it("ends with the first call that is answered", () => {
    const { db, call } = setup();
    for (let i = 0; i < 4; i += 1) call("main", "HTTP status 401");
    call("main", null);
    expect(providerFailing(db, "main")).toBeNull();
  });

  it("counts an answer outside the schema as an answer", () => {
    const { db, call } = setup();
    call("main", "HTTP status 401");
    call("main", "HTTP status 401");
    call("main", "invalid output: judgments: Required");
    call("main", "HTTP status 401");
    expect(providerFailing(db, "main")).toBeNull();
  });

  it("looks at each provider by itself", () => {
    const { db, call } = setup();
    for (let i = 0; i < 3; i += 1) {
      call("main", "HTTP status 401");
      call("other", null);
    }
    expect(providerFailing(db, "main")?.calls).toBe(3);
    expect(providerFailing(db, "other")).toBeNull();
  });
});

describe("lastDigestFailure", () => {
  const digest = (db: ReturnType<typeof createTestDb>, at: string) =>
    db
      .prepare("INSERT INTO digests (period_start, period_end, created_at, trigger, executive_summary, article_count) VALUES (?, ?, ?, 'manual', 'x', 1)")
      .run(at, at, at);

  it("is null when no digest was ever asked for, and when the latest call was answered", () => {
    const { db, call } = setup();
    expect(lastDigestFailure(db)).toBeNull();
    call("main", "HTTP status 401", "digest");
    call("main", null, "digest");
    expect(lastDigestFailure(db)).toBeNull();
  });

  it("gives the time and the message of the latest call that failed", () => {
    const { db, call } = setup();
    digest(db, "2026-03-01T09:00:00.000Z");
    const at = call("main", "HTTP status 401", "digest");
    expect(lastDigestFailure(db)).toEqual({ at, message: "HTTP status 401" });
  });

  it("is null once a digest was made after the failure", () => {
    const { db, call } = setup();
    call("main", "HTTP status 401", "digest");
    digest(db, "2026-03-01T11:00:00.000Z");
    expect(lastDigestFailure(db)).toBeNull();
  });
});
