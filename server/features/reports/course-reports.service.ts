import { ADMIN_COURSE_REPORTS_PER_PAGE, COURSE_REPORT_NOTES_SHOWN } from "#shared/contracts/admin";
import type { AdminCourseReportDismissInput, AdminCourseReportListInput, AdminCourseReportListView } from "#shared/contracts/admin";
import type { CourseReportCreateInput } from "#shared/contracts/course-report";
import { listAdminEmails } from "#server/auth/account-rows";
import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import type { AdminContext } from "#server/auth/admin-context";
import { auditEventStatement } from "#server/features/audit";
import { getPublicNames } from "#server/features/authors";
import { courseNotFoundError, getAdminCourses } from "#server/features/courses";
import { outboxMessageStatement } from "#server/features/outbox";
import { findOpenCourse } from "#server/features/progress";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isUniqueViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import { courseReportedMessage } from "./course-reports.emails";
import { toCourseReportGroups } from "./course-reports.mappers";
import {
  closeCourseReportsStatement,
  countOpenReportsOfCourse,
  countReasonsOfCourses,
  countReportedCourses,
  insertCourseReportStatement,
  listCourseReportGroups,
  listNotesOfCourses,
  touchOpenCourseReportsStatement,
} from "./course-reports.repository";
import { reportAlreadyOpenError, reportOwnCourseError, reportResolvedError, reportsChangedError } from "./reports.errors";

// Course reports (M28, decision 0078). A verified learner says what is wrong with a course they may open; the admin dismisses
// a course's reports, or takes the course down, which closes them too (courses/admin-courses.service.ts).

export interface CreateCourseReportOptions {
  db: Db;
  actor: Actor;
  siteOrigin: string;
  afterCommit: (outboxIds: string[]) => void;
  input: CourseReportCreateInput;
  now: number;
}

/** Saves the report. The course's first open one also emails every admin. */
export async function createCourseReport(options: CreateCourseReportOptions) {
  const { db, actor, siteOrigin, afterCommit, input, now } = options;
  const { courseId, reason, note = null } = input;
  const reporterUserId = requireUserId(actor);
  const found = await findOpenCourse({ db, actor, courseId });
  if (!found) throw courseNotFoundError();
  if (found.isOwner) throw reportOwnCourseError();

  async function save(extra: BatchStep[]) {
    const report = insertCourseReportStatement({ db, id: newId(), courseId, reporterUserId, reason, note, now });
    try {
      await runBatch({ db, steps: [{ statement: report }, ...extra] });
    } catch (error) {
      if (isUniqueViolation({ error, indexName: "course_reports." })) throw reportAlreadyOpenError();
      throw error;
    }
  }

  if ((await countOpenReportsOfCourse({ db, courseId })) === 0) {
    const emails = (await listAdminEmails(db)).map((to) =>
      outboxMessageStatement({ db, message: { kind: "email", payload: courseReportedMessage({ to, siteOrigin, courseTitle: found.course.title }) }, now }));
    try {
      await save([
        { statement: touchOpenCourseReportsStatement({ db, courseId }), expectRows: 1 },
        ...emails.map(({ statement }) => ({ statement })),
      ]);
      afterCommit(emails.map((email) => email.id));
      return { reported: true as const };
    } catch (error) {
      // Another learner's report came first and sent the emails.
      if (!isBatchGuardError(error)) throw error;
    }
  }
  await save([]);
  return { reported: true as const };
}

export async function listCourseReportsForAdmin(options: { db: Db; input: AdminCourseReportListInput }): Promise<AdminCourseReportListView> {
  const { db, input } = options;
  const { page, status } = input;
  const limit = ADMIN_COURSE_REPORTS_PER_PAGE;
  const [groups, total] = await Promise.all([
    listCourseReportGroups({ db, status, limit, offset: (page - 1) * limit }),
    countReportedCourses({ db, status }),
  ]);
  const courseIds = groups.map((group) => group.courseId);
  const [courses, reasons, notes] = await Promise.all([
    getAdminCourses({ db, ids: courseIds }),
    countReasonsOfCourses({ db, courseIds, status }),
    listNotesOfCourses({ db, courseIds, status, perCourse: COURSE_REPORT_NOTES_SHOWN }),
  ]);
  const names = await getPublicNames({ db, userIds: [...courses.values()].map((course) => course.ownerId) });
  return { courses: toCourseReportGroups({ groups, courses, names, reasons, notes }), page, pageCount: Math.max(1, Math.ceil(total / limit)), total };
}

export interface DismissCourseReportsOptions extends Omit<AdminContext, "siteOrigin" | "afterCommit"> {
  input: AdminCourseReportDismissInput;
}

/** Closes the course's open reports, only while they are as many as the admin saw: none is closed unread. */
export async function dismissCourseReports(options: DismissCourseReportsOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { courseId, reportCount } = input;
  try {
    await runBatch({
      db,
      steps: [
        { statement: closeCourseReportsStatement({ db, courseId, status: "dismissed", resolvedBy: actorId, now }), expectRows: reportCount },
        {
          statement: auditEventStatement({
            db, actorId, action: "admin.courseReport.dismiss", targetType: "course", targetId: courseId, metadata: { reports: reportCount }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const open = await countOpenReportsOfCourse({ db, courseId });
    throw open === 0 ? reportResolvedError() : reportsChangedError(open);
  }
  return { closedCount: reportCount };
}
