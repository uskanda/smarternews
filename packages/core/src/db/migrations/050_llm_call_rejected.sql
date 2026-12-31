-- 1 for a model call the provider refused before the model ran: it answered with an HTTP status from 400 to 499,
-- such as a key it does not accept. Such a call used nothing, so the allowance of digests does not count it.
-- 0 for every other call, and for the calls that came before this column.
ALTER TABLE llm_calls ADD COLUMN rejected INTEGER NOT NULL DEFAULT 0;
