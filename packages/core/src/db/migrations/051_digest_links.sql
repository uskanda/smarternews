-- Digests gain the places where the executive summary speaks of an article: a JSON list of `start`, `end` and
-- `articleId`, over the plain text of `executive_summary`. The lines of `sections` keep theirs in their JSON.
-- The digests already there have none, and are shown as before.
ALTER TABLE digests ADD COLUMN executive_links TEXT NOT NULL DEFAULT '[]';
