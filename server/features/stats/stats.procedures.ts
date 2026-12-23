import { requireUserId } from "#server/auth/actor";
import { os } from "#server/orpc/base";
import { getAdminStats } from "./admin-stats.service";
import { getStatsOverview } from "./stats.service";

// Author stats (plan M13). The policy is the one of the same name in server/auth/policies.ts.

export const statsProcedures = {
  overview: os.stats.overview.handler(async ({ context }) => getStatsOverview({ db: context.db, actorId: requireUserId(context.actor) })),
};

/** admin.stats.* (M28): the whole site. */
export const adminStatsProcedures = {
  overview: os.admin.stats.overview.handler(async ({ context }) => getAdminStats({ db: context.db })),
};
