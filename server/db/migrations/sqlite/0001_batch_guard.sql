-- Row-count guards inside one db.batch (decision 0012).
-- runBatch adds `INSERT INTO batch_guard (name, expected, actual) VALUES (?, ?, changes())` after a guarded
-- statement. changes() is the row count of the statement just before it. If the count is wrong, the trigger
-- aborts, and D1 rolls back the whole batch. The view stores nothing.
CREATE VIEW `batch_guard` AS SELECT '' AS `name`, 0 AS `expected`, 0 AS `actual`;
--> statement-breakpoint
CREATE TRIGGER `batch_guard_check` INSTEAD OF INSERT ON `batch_guard`
WHEN NEW.`actual` <> NEW.`expected`
BEGIN
  SELECT RAISE(ABORT, 'BATCH_GUARD_FAILED');
END;
