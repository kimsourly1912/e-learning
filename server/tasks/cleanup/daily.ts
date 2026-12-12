import { db } from "hub:db";
import { defineTask } from "nitropack/runtime";
import { runDailyCleanup } from "#server/features/cleanup";
import { runJob } from "#server/features/jobs";
import { createBlobFileStore } from "#server/utils/blob-file-store";
import { cambodiaLocalDate } from "#server/utils/time";

const files = createBlobFileStore();

// Every 5 minutes (server/scheduled-tasks.ts), once per Cambodia day by its run key: the first fire after Cambodia
// midnight runs it, and a failed run is retried on the next fire instead of waiting a day (as the weekly badges do).
export default defineTask({
  meta: { name: "cleanup:daily", description: "Delete expired sessions and tokens, old outbox rows and unused files" },
  async run() {
    const now = Date.now();
    const outcome = await runJob({
      db,
      name: "cleanup:daily",
      runKey: cambodiaLocalDate(now),
      now,
      run: async () => {
        await runDailyCleanup({ db, files, now });
      },
    });
    return { result: outcome.status };
  },
});
