import { requireUserId } from "#server/auth/actor";
import { adminContext } from "#server/orpc/admin-context";
import { os } from "#server/orpc/base";
import { deliverOutboxAfterCommit } from "#server/orpc/outbox";
import { createCourseReport, dismissCourseReports, listCourseReportsForAdmin } from "./course-reports.service";
import { createReport, listOpenReports, resolveReport } from "./reports.service";

// Nickname reports (plan M12). Each procedure's policy is the one of the same name in server/auth/policies.ts, applied
// before input is validated. The reporter and the author come from the session, never the input.

export const reportProcedures = {
  create: os.report.create.handler(async ({ context, input }) => createReport({ db: context.db, actor: context.actor, input, now: Date.now() })),
  listOpen: os.report.listOpen.handler(async ({ context }) => listOpenReports({ db: context.db })),
  resolve: os.report.resolve.handler(async ({ context, input }) =>
    resolveReport({ db: context.db, actorId: requireUserId(context.actor), requestId: context.requestId, input, now: Date.now() })),
};

export const courseReportProcedures = {
  create: os.courseReport.create.handler(async ({ context, input }) =>
    createCourseReport({
      db: context.db,
      actor: context.actor,
      siteOrigin: context.siteOrigin,
      afterCommit: (ids) => deliverOutboxAfterCommit({ context, ids }),
      input,
      now: Date.now(),
    })),
};

export const adminCourseReportProcedures = {
  list: os.admin.courseReport.list.handler(async ({ context, input }) => listCourseReportsForAdmin({ db: context.db, input })),
  dismiss: os.admin.courseReport.dismiss.handler(async ({ context, input }) => dismissCourseReports({ ...adminContext(context), input })),
};
