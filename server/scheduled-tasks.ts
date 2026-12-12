// Cron (UTC) -> Nitro task names. The single list of scheduled jobs.
// nuxt.config.ts passes it to Nitro, which runs the tasks when Cloudflare fires that cron.
// Nitro does not add crons to the Worker config, so wrangler.jsonc lists the same crons under
// triggers.crons for each environment; server/tests/scheduled-tasks.test.ts keeps the two in step.
// Not in server/tasks/: Nitro treats every file there as a task.

export const SCHEDULED_TASKS: Record<string, string[]> = {
  // Retries outbox messages that after-commit delivery could not send, and closes exam tries whose time ran out
  // (plan M10: an abandoned try counts as one of the three).
  "*/5 * * * *": ["outbox:deliver", "exams:close-expired"],
  // Monday 00:05 in Cambodia: weekly_top_10 for last week's top 10 (plan M12). Five minutes after the week turns, so an
  // award stamped Sunday 23:59 has committed.
  "5 17 * * 0": ["leaderboard:weekly-badges"],
};
