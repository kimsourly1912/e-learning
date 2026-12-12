import { os } from "#server/orpc/base";
import { getAllTimeBoard, getWeeklyBoard } from "./leaderboard.service";

// The leaderboards (plan M12). Each procedure's policy is the one of the same name in server/auth/policies.ts. The
// caller (for `me` and `isMe`) comes from the session, never the input.

export const leaderboardProcedures = {
  weekly: os.leaderboard.weekly.handler(async ({ context }) => getWeeklyBoard({ db: context.db, actor: context.actor, now: Date.now() })),
  allTime: os.leaderboard.allTime.handler(async ({ context }) => getAllTimeBoard({ db: context.db, actor: context.actor })),
};
