import { db } from "hub:db";
import { defineTask, useRuntimeConfig } from "nitropack/runtime";
import { sendApiKeyEndEmails } from "#server/features/api-keys";
import { runJob } from "#server/features/jobs";

// Every 5 minutes (server/scheduled-tasks.ts): one email to an author before their API key ends (decision 0075). No run
// key: apikey.end_email_at stops a second email, and after an outage the next fire catches up. outbox:deliver sends it.
export default defineTask({
  meta: { name: "api-keys:end-emails", description: "Queue an email for API keys that end soon" },
  async run() {
    const now = Date.now();
    const outcome = await runJob({
      db,
      name: "api-keys:end-emails",
      now,
      run: async () => {
        await sendApiKeyEndEmails({ db, siteOrigin: useRuntimeConfig().public.siteUrl.replace(/\/+$/, ""), now });
      },
    });
    return { result: outcome.status };
  },
});
