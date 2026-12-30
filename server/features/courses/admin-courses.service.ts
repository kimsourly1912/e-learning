import { ADMIN_COURSES_PER_PAGE } from "#shared/contracts/admin";
import type { AdminCourseActionInput, AdminCourseItem, AdminCourseListInput, AdminCourseListView, AdminCourseRestoreInput } from "#shared/contracts/admin";
import type { AdminContext } from "#server/auth/admin-context";
import { auditEventStatement } from "#server/features/audit";
import { getPublicNames } from "#server/features/authors";
import { getLearningStats } from "#server/features/progress";
import { closeCourseReportsStatement } from "#server/features/reports";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import {
  countAdminCourseRowsByState,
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
    state: row.state,
    takenDown: row.takenDownAt === null ? null : { at: row.takenDownAt, reason: row.takedownReason ?? "" },
    learners: stats.byCourse.get(row.id)?.learners ?? 0,
    version: row.version,
  }));
}

export async function listCoursesForAdmin(options: { db: Db; input: AdminCourseListInput }): Promise<AdminCourseListView> {
  const { db, input } = options;
  const { page, state, ...filters } = input;
  const limit = ADMIN_COURSES_PER_PAGE;
  const [rows, stateRows] = await Promise.all([
    listAdminCourseRows({ db, ...filters, state, limit, offset: (page - 1) * limit }),
    countAdminCourseRowsByState({ db, ...filters }),
  ]);
  const counts = { published: 0, unpublished: 0, takenDown: 0, hidden: 0 };
  for (const row of stateRows) counts[row.state] = row.courses;
  const total = state ? counts[state] : counts.published + counts.unpublished + counts.takenDown + counts.hidden;
  return { courses: await toItems({ db, rows }), page, pageCount: Math.max(1, Math.ceil(total / limit)), total, counts };
}

export interface AdminCourseActionOptions extends AdminContext {
  input: AdminCourseActionInput;
}

export interface AdminCourseRestoreOptions extends AdminContext {
  input: AdminCourseRestoreInput;
}

interface ActOptions extends AdminCourseRestoreOptions {
  action: "admin.course.takeDown" | "admin.course.restore";
  /** The guarded change of the course's row. */
  change: BatchStep["statement"];
}

async function act(options: ActOptions): Promise<AdminCourseItem> {
  const { db, actorId, requestId, now, input, action, change } = options;
  const { id, expectedVersion } = input;
  const takeDown = action === "admin.course.takeDown";

  /** The course when this can be done to it now, or the refusal that says why not. */
  async function requireTarget() {
    const row = await findAdminCourseRow({ db, id });
    if (!row) throw courseNotFoundError();
    if (takeDown && row.takenDownAt !== null) throw invalidCourseStateError("The course is already taken down");
    if (!takeDown && row.takenDownAt === null) throw invalidCourseStateError("The course isn't taken down");
    if (row.version !== expectedVersion) throw versionConflictError(row.version);
  }

  await requireTarget();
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
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    await requireTarget();
    throw versionConflictError();
  }
  const row = await findAdminCourseRow({ db, id });
  if (!row) throw courseNotFoundError();
  const [item] = await toItems({ db, rows: [row] });
  return item!;
}

/** Closes a published or unpublished course to everyone but its author, learners in the middle of it included. */
export async function takeDownCourse(options: AdminCourseActionOptions) {
  const { db, actorId, now, input } = options;
  return act({ ...options, action: "admin.course.takeDown", change: takeDownCourseStatement({ db, ...input, takenDownBy: actorId, now }) });
}

export async function restoreCourse(options: AdminCourseRestoreOptions) {
  const { db, now, input } = options;
  return act({ ...options, action: "admin.course.restore", change: restoreCourseStatement({ db, ...input, now }) });
}
