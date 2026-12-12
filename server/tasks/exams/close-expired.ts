import { db } from "hub:db";
import { defineTask } from "nitropack/runtime";
import { closeExpiredTries } from "#server/features/exams";
import { runJob } from "#server/features/jobs";

// Every 5 minutes (server/scheduled-tasks.ts): closes and grades exam tries past their deadline and the 30-second
// grace, so an abandoned try counts (plan M10). No run key: every fire should look; runJob stops two fires from
// overlapping, and each close is guarded on the try still being open, so a run beside a learner's read is safe.
export default defineTask({
  meta: { name: "exams:close-expired", description: "Close exam tries whose time ran out" },
  async run() {
    const now = Date.now();
    const outcome = await runJob({
      db,
      name: "exams:close-expired",
      now,
      run: async () => {
        await closeExpiredTries({ db, now });
      },
    });
    return { result: outcome.status };
  },
});
