import { db } from "hub:db";
import { defineTask } from "nitropack/runtime";
import { runJob } from "#server/features/jobs";
import { awardWeeklyTopBadges } from "#server/features/leaderboard";
import { boardWeeks, msSinceWeekStart } from "#server/features/points";

/** Wait this long after the Cambodia week turns, so an award stamped Sunday 23:59 has committed. */
const SETTLE_MS = 5 * 60 * 1000;

// Every 5 minutes (server/scheduled-tasks.ts): weekly_top_10 for last week's visible top 10 (plan M12). The run key is
// last week's Monday, so it runs once a week, from Monday 00:05 Cambodia time; a run that failed is retried on the next
// fire (M12 review: a once-a-week cron lost the week on one failure), and the badge's primary key keeps a retry safe.
export default defineTask({
  meta: { name: "leaderboard:weekly-badges", description: "Give last week's top 10 their badge" },
  async run() {
    const now = Date.now();
    if (msSinceWeekStart(now) < SETTLE_MS) return { result: "waiting" };
    const outcome = await runJob({
      db,
      name: "leaderboard:weekly-badges",
      runKey: boardWeeks(now).lastWeek,
      now,
      run: async () => {
        await awardWeeklyTopBadges({ db, now });
      },
    });
    return { result: outcome.status };
  },
});
