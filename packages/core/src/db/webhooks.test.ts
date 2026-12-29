import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "./database.ts";
import { listRules } from "./rules.ts";

const SHIPPED = join(import.meta.dirname, "migrations");

describe("the migration that lets a rule send to the webhook", () => {
  it("keeps the rules there were, with their ids and actions, and takes a rule that only sends", () => {
    // The database as it was before the migration: every shipped file below 049.
    const before = mkdtempSync(join(tmpdir(), "sn-migrations-"));
    try {
      for (const name of readdirSync(SHIPPED).filter((each) => /^\d+_.*\.sql$/.test(each) && Number.parseInt(each, 10) < 49)) cpSync(join(SHIPPED, name), join(before, name));
      const db = openDatabase(":memory:");
      migrate(db, before);
      db.exec(`INSERT INTO rules (id, scope, conditions, star, notify, created_at) VALUES (7, 'all', '[{"fields":["title"],"match":"contains","value":"x"}]', 1, 1, '2026-01-01T00:00:00.000Z')`);

      migrate(db);

      expect(listRules(db)).toEqual([expect.objectContaining({ id: 7, actions: ["star", "notify"], enabled: true })]);
      expect(() => db.exec(`INSERT INTO rules (scope, conditions, created_at) VALUES ('all', '[]', '2026-01-01T00:00:00.000Z')`)).toThrow();
      db.exec(`INSERT INTO rules (scope, conditions, webhook, created_at) VALUES ('all', '[]', 1, '2026-01-01T00:00:00.000Z')`);
      expect(listRules(db).at(-1)!.actions).toEqual(["webhook"]);
    } finally {
      rmSync(before, { recursive: true, force: true });
    }
  });
});
