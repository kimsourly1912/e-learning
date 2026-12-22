import { os } from "#server/orpc/base";
import { getMeSummary } from "./me.service";

// The signed-in summary (redesign group 2). Its policy is the one of the same name in server/auth/policies.ts. The
// user comes from the session, never the input.

export const meProcedures = {
  summary: os.me.summary.handler(async ({ context, input }) =>
    getMeSummary({ db: context.db, actor: context.actor, input, applicationsOpen: context.authorApplicationsOpen, now: Date.now() })),
};
