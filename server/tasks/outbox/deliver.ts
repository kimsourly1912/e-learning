import { db } from "hub:db";
import { defineTask } from "nitropack/runtime";
import { runJob } from "#server/features/jobs";
import { deliverOutbox } from "#server/features/outbox";
import { createOutboxSenders } from "#server/features/outbox/outbox.senders";

const senders = createOutboxSenders({ dev: import.meta.dev });

// Every 5 minutes (server/scheduled-tasks.ts). No run key: every fire should look for due
// messages; runJob still stops two fires from overlapping.
export default defineTask({
  meta: { name: "outbox:deliver", description: "Send outbox messages that are due" },
  async run() {
    const now = Date.now();
    const outcome = await runJob({
      db,
      name: "outbox:deliver",
      now,
      run: async () => {
        await deliverOutbox({ db, senders, now });
      },
    });
    return { result: outcome.status };
  },
});
