-- Row-count guards inside one db.batch (decision 0012).
-- runBatch adds `INSERT INTO batch_guard (name, expected, actual) VALUES ('guard', <n>, changes())` after a
-- guarded statement, with the expected count written in as a checked integer literal (no bound parameters:
-- drizzle-orm 0.45's D1 batch crashes on raw SQL with parameters; see guardStatement in server/utils/batch.ts).
-- changes() is the row count of the statement just before it. If the count is wrong, the trigger aborts, and
-- D1 rolls back the whole batch. The view stores nothing.
CREATE VIEW `batch_guard` AS SELECT '' AS `name`, 0 AS `expected`, 0 AS `actual`;
--> statement-breakpoint
CREATE TRIGGER `batch_guard_check` INSTEAD OF INSERT ON `batch_guard`
WHEN NEW.`actual` <> NEW.`expected`
BEGIN
  SELECT RAISE(ABORT, 'BATCH_GUARD_FAILED');
END;
