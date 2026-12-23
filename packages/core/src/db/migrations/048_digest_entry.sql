-- Digests gain the time a reader first opened them, for the mark beside the entry of digests: one that was
-- never opened has none. The digests already there count as opened, so that the mark does not appear for all
-- of them at once.
ALTER TABLE digests ADD COLUMN opened_at TEXT;
UPDATE digests SET opened_at = created_at;

-- The order of every list whose entry keeps no order of its own. Newest first, as every such list has been.
ALTER TABLE settings ADD COLUMN default_sort TEXT NOT NULL DEFAULT 'newest' CHECK (default_sort IN ('newest', 'oldest', 'relevance'));

-- A list view may now keep a format without an order: NULL is the default order of the settings, whatever it
-- is when the list is read. SQLite cannot drop NOT NULL, so the table is made again, as in 031, 033 and 043, and
-- takes over its rows with their ids. A row that was newest first was in the default order, and follows it from
-- now on. No table refers to list_views.
CREATE TABLE list_views_new (
  id INTEGER PRIMARY KEY,
  list TEXT NOT NULL CHECK (list IN ('unread', 'all', 'starred', 'generated', 'feeds', 'uncategorized', 'category', 'category_generated', 'feed')),
  category_id INTEGER REFERENCES categories (id) ON DELETE CASCADE,
  feed_id INTEGER REFERENCES feeds (id) ON DELETE CASCADE,
  sort TEXT CHECK (sort IN ('newest', 'oldest', 'relevance', 'starred')),
  format TEXT NOT NULL DEFAULT 'standard' CHECK (format IN ('standard', 'compact', 'expanded')),
  CHECK (sort IS NULL OR sort <> 'starred' OR list = 'starred'),
  CHECK (
    (list IN ('category', 'category_generated') AND category_id IS NOT NULL AND feed_id IS NULL)
    OR (list = 'feed' AND feed_id IS NOT NULL AND category_id IS NULL)
    OR (list NOT IN ('category', 'category_generated', 'feed') AND category_id IS NULL AND feed_id IS NULL)
  )
);
INSERT INTO list_views_new (id, list, category_id, feed_id, sort, format)
  SELECT id, list, category_id, feed_id, CASE WHEN sort = 'newest' THEN NULL ELSE sort END, format FROM list_views;
DROP TABLE list_views;
ALTER TABLE list_views_new RENAME TO list_views;
CREATE UNIQUE INDEX list_views_target ON list_views (list, IFNULL(category_id, 0), IFNULL(feed_id, 0));
