# Database rules

- Migrations: `pnpm db:generate --name <name>` (custom SQL: add `--custom`). Read the SQL by hand.
  Deploys apply migrations before the new code goes live, so each migration must work with the code
  still live: add tables and nullable or defaulted columns; rename or drop only after a deploy that
  stopped using them. Check: review.
- A `DROP TABLE`, `DROP COLUMN`, `RENAME` or table rebuild needs `-- safe: <why the live code no longer uses it>` on the
  line right above it, with no blank line between. Check: `test/unit/migrations.test.ts`.
- drizzle-kit adds an unneeded rebuild of the `courses` table to new migrations. A rebuild on D1 acts on every table
  that points at `courses`, so remove it by hand and say why in a comment, as `0018_api_keys.sql` does. No
  `-- safe:` comment allows it. Check: `test/unit/migrations.test.ts`.
- Undo a bad deploy: re-run the deploy of the last good commit, or `wrangler rollback` for the code
  (migrations stay applied, hence the rule above); for data, `wrangler d1 time-travel restore` (D1 Time
  Travel: any minute of the last 30 days, 7 on Workers Free). Before rolling back to code older than M23,
  discard open updates (or `DELETE FROM course_updates`): the old code's edits fail on the update triggers.
  Older than 0086: also `UPDATE courses SET archived_at = NULL`, or edits of archived courses fail on theirs. Check: review.
