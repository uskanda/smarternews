-- A rule may now send the article it matched to the webhook of the configuration file. The check that a rule
-- does something takes the new action in; SQLite cannot change a CHECK, so the table is made again and takes
-- over its rows with their ids. Nothing refers to a rule by id.

CREATE TABLE rules_new (
  id INTEGER PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('all', 'category', 'feed')),
  category_id INTEGER REFERENCES categories (id) ON DELETE CASCADE,
  feed_id INTEGER REFERENCES feeds (id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  -- A JSON list of conditions: fields, match and value, as a filter's.
  conditions TEXT NOT NULL,
  star INTEGER NOT NULL DEFAULT 0,
  mark_read INTEGER NOT NULL DEFAULT 0,
  notify INTEGER NOT NULL DEFAULT 0,
  summarize INTEGER NOT NULL DEFAULT 0,
  webhook INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  CHECK (star + mark_read + notify + summarize + webhook > 0),
  CHECK (
    (scope = 'all' AND category_id IS NULL AND feed_id IS NULL)
    OR (scope = 'category' AND category_id IS NOT NULL AND feed_id IS NULL)
    OR (scope = 'feed' AND feed_id IS NOT NULL AND category_id IS NULL)
  )
);
INSERT INTO rules_new (id, scope, category_id, feed_id, enabled, conditions, star, mark_read, notify, summarize, created_at)
  SELECT id, scope, category_id, feed_id, enabled, conditions, star, mark_read, notify, summarize, created_at FROM rules;
DROP TABLE rules;
ALTER TABLE rules_new RENAME TO rules;

-- The feed articles a rule asked to send to the webhook, one row an article, and what became of the sending.
-- A row goes with its article.
CREATE TABLE webhook_deliveries (
  article_id INTEGER PRIMARY KEY REFERENCES articles (id) ON DELETE CASCADE,
  requested_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  -- When it is tried next. NULL once it was delivered or given up.
  next_attempt_at TEXT,
  delivered_at TEXT,
  -- Why the last attempt failed, in a few words: a status or a kind of failure, never the answer's content.
  last_error TEXT
);
CREATE INDEX webhook_deliveries_due ON webhook_deliveries (next_attempt_at) WHERE next_attempt_at IS NOT NULL;
