import { ADMIN_COURSES_PER_PAGE } from "#shared/contracts/admin";
import type { AdminCourseActionInput, AdminCourseItem, AdminCourseListInput, AdminCourseListView } from "#shared/contracts/admin";
import { findUserEmail } from "#server/auth/account-rows";
import type { AdminContext } from "#server/auth/admin-context";
import { auditEventStatement } from "#server/features/audit";
import { getPublicNames } from "#server/features/authors";
import { outboxMessageStatement } from "#server/features/outbox";
import { getLearningStats } from "#server/features/progress";
import { closeCourseReportsStatement } from "#server/features/reports";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { courseRestoredMessage, courseTakenDownMessage } from "./admin-courses.emails";
import {
  countAdminCourseRows,
  findAdminCourseRow,
  listAdminCourseRows,
  restoreCourseStatement,
  takeDownCourseStatement,
} from "./admin-courses.repository";
import type { AdminCourseRow } from "./admin-courses.repository";
import { followLiveVersionStatement } from "./course-updates.repository";
import { courseNotFoundError, invalidCourseStateError, versionConflictError } from "./courses.errors";

// The admin's course list, takedown and restore (M28, decision 0068). Each caller has passed the policy. Kept out of the
// feature's index: it asks the progress feature, which stands on this one.

async function toItems(options: { db: Db; rows: AdminCourseRow[] }): Promise<AdminCourseItem[]> {
  const { db, rows } = options;
  const [names, stats] = await Promise.all([
    getPublicNames({ db, userIds: [...new Set(rows.map((row) => row.ownerId))] }),
    getLearningStats({ db, courseIds: rows.map((row) => row.id) }),
  ]);
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    ownerId: row.ownerId,
    ownerName: names.get(row.ownerId) ?? null,
    // The repository reads no draft.
    status: row.status === "published" ? "published" : "unpublished",
    takenDown: row.takenDownAt === null ? null : { at: row.takenDownAt, reason: row.takedownReason ?? "" },
    learners: stats.byCourse.get(row.id)?.learners ?? 0,
    version: row.version,
  }));
}

export async function listCoursesForAdmin(options: { db: Db; input: AdminCourseListInput }): Promise<AdminCourseListView> {
  const { db, input } = options;
  const { page, ...filters } = input;
  const limit = ADMIN_COURSES_PER_PAGE;
  const [rows, total] = await Promise.all([
    listAdminCourseRows({ db, ...filters, limit, offset: (page - 1) * limit }),
    countAdminCourseRows({ db, ...filters }),
  ]);
  return { courses: await toItems({ db, rows }), page, pageCount: Math.max(1, Math.ceil(total / limit)), total };
}

export interface AdminCourseActionOptions extends AdminContext {
  input: AdminCourseActionInput;
}

async function act(options: AdminCourseActionOptions & { action: "admin.course.takeDown" | "admin.course.restore" }): Promise<AdminCourseItem> {
  const { db, actorId, requestId, siteOrigin, afterCommit, now, input, action } = options;
  const { id, expectedVersion, reason } = input;
  const takeDown = action === "admin.course.takeDown";

  /** The course when this can be done to it now, or the refusal that says why not. */
  async function requireTarget() {
    const row = await findAdminCourseRow({ db, id });
    if (!row) throw courseNotFoundError();
    if (takeDown && row.takenDownAt !== null) throw invalidCourseStateError("The course is already taken down");
    if (!takeDown && row.takenDownAt === null) throw invalidCourseStateError("The course isn't taken down");
    if (row.version !== expectedVersion) throw versionConflictError(row.version);
    return row;
  }

  const course = await requireTarget();
  // owner_id is a restrict key, so the owner's row is there.
  const to = await findUserEmail({ db, userId: course.ownerId });
  if (to === null) throw courseNotFoundError();
  const message = takeDown ? courseTakenDownMessage : courseRestoredMessage;
  const email = outboxMessageStatement({ db, message: { kind: "email", payload: message({ to, siteOrigin, course, reason }) }, now });
  const change = takeDown
    ? takeDownCourseStatement({ db, id, expectedVersion, reason, takenDownBy: actorId, now })
    : restoreCourseStatement({ db, id, expectedVersion, now });
  try {
    await runBatch({
      db,
      steps: [
        { statement: change, expectRows: 1 },
        // An open update (M23) follows the live version, so the author can go on editing it.
        { statement: followLiveVersionStatement({ db, courseId: id, fromVersion: expectedVersion }) },
        // A takedown is the answer to the course's open reports (decision 0078), whatever their number.
        ...(takeDown ? [{ statement: closeCourseReportsStatement({ db, courseId: id, status: "actioned", resolvedBy: actorId, now }) }] : []),
        // Never the reason: audit rows hold no typed text.
        { statement: auditEventStatement({ db, actorId, action, targetType: "course", targetId: id, requestId, now }) },
        { statement: email.statement },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    await requireTarget();
    throw versionConflictError();
  }
  afterCommit([email.id]);
  const row = await findAdminCourseRow({ db, id });
  if (!row) throw courseNotFoundError();
  const [item] = await toItems({ db, rows: [row] });
  return item!;
}

/** Closes a published or unpublished course to everyone but its author, learners in the middle of it included. */
export async function takeDownCourse(options: AdminCourseActionOptions) {
  return act({ ...options, action: "admin.course.takeDown" });
}

export async function restoreCourse(options: AdminCourseActionOptions) {
  return act({ ...options, action: "admin.course.restore" });
}
