import { db } from "hub:db";
import { defineTask } from "nitropack/runtime";
import { runJob } from "#server/features/jobs";
import { awardWeeklyTopBadges } from "#server/features/leaderboard";
import { boardWeeks } from "#server/features/points";

// Sunday 17:05 UTC (server/scheduled-tasks.ts), just after the Cambodia week turns at Monday 00:00: weekly_top_10 for
// last week's visible top 10 (plan M12). The run key is last week's Monday, so a repeated fire is skipped; a run that
// died part way runs again after the lease, and the badge's primary key keeps that safe.
export default defineTask({
  meta: { name: "leaderboard:weekly-badges", description: "Give last week's top 10 their badge" },
  async run() {
    const now = Date.now();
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
