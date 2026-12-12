import { requireUserId } from "#server/auth/actor";
import { os } from "#server/orpc/base";
import { createReport, listOpenReports, resolveReport } from "./reports.service";

// Nickname reports (plan M12). Each procedure's policy is the one of the same name in server/auth/policies.ts, applied
// before input is validated. The reporter and the author come from the session, never the input.

export const reportProcedures = {
  create: os.report.create.handler(async ({ context, input }) => createReport({ db: context.db, actor: context.actor, input, now: Date.now() })),
  listOpen: os.report.listOpen.handler(async ({ context }) => listOpenReports({ db: context.db })),
  resolve: os.report.resolve.handler(async ({ context, input }) =>
    resolveReport({ db: context.db, actorId: requireUserId(context.actor), requestId: context.requestId, input, now: Date.now() })),
};
