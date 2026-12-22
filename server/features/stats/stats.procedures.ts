import { requireUserId } from "#server/auth/actor";
import { os } from "#server/orpc/base";
import { getStatsOverview } from "./stats.service";

// Author stats (plan M13). The policy is the one of the same name in server/auth/policies.ts.

export const statsProcedures = {
  overview: os.stats.overview.handler(async ({ context }) => getStatsOverview({ db: context.db, actorId: requireUserId(context.actor) })),
};
