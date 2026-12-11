// Cron (UTC) -> Nitro task names. The single list of scheduled jobs.
// nuxt.config.ts passes it to Nitro, which runs the tasks when Cloudflare fires that cron.
// Nitro does not add crons to the Worker config, so wrangler.jsonc lists the same crons under
// triggers.crons for each environment; server/tests/scheduled-tasks.test.ts keeps the two in step.
// Not in server/tasks/: Nitro treats every file there as a task.

export const SCHEDULED_TASKS: Record<string, string[]> = {
  // Retries outbox messages that after-commit delivery could not send.
  "*/5 * * * *": ["outbox:deliver"],
};
