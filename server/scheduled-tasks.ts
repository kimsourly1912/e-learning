// Cron (UTC) -> Nitro task names. The single list of scheduled jobs.
// nuxt.config.ts passes it to Nitro, which runs the tasks when Cloudflare fires that cron.
// Nitro does not add crons to the Worker config, so wrangler.jsonc lists the same crons under
// triggers.crons for each environment; server/tests/scheduled-tasks.test.ts keeps the two in step.
// Not in server/tasks/: Nitro treats every file there as a task.

export const SCHEDULED_TASKS: Record<string, string[]> = {
  // Retries outbox messages that after-commit delivery could not send, and closes exam tries whose time ran out
  // (plan M10: an abandoned try counts as one of the three). The weekly badges (plan M12) also run here: their run key
  // is last week's Monday, so they run once a week, from Monday 00:05 Cambodia time, and a failed run is retried five
  // minutes later instead of waiting a week.
  // The daily cleanup (plan M13) works the same way with the Cambodia date as its run key: once a day, from Cambodia
  // midnight, and retried on the next fire if it failed.
  // The API key end emails (decision 0075) have no run key: each key's end_email_at stops a second email.
  "*/5 * * * *": ["outbox:deliver", "exams:close-expired", "leaderboard:weekly-badges", "cleanup:daily", "api-keys:end-emails"],
};
