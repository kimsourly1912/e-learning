import type { MeSummaryInput, MeSummaryView } from "#shared/contracts/me";
import type { Actor } from "#server/auth/actor";
import { getApplicationStanding } from "#server/features/authors";
import { listOwnedCourseIds } from "#server/features/courses";
import { getCertificateStates, getExamStatuses } from "#server/features/exams";
import { findMyAvatar } from "#server/features/profiles";
import { getMyCourseSummary, isExamUnlocked } from "#server/features/progress";
import type { Db } from "#server/utils/db";
import { toMeSummary } from "./me.mappers";

// The signed-in summary (redesign group 2). It owns no table: each part comes from the owning feature's service, so
// the numbers are the ones My learning, the exam page and settings show. The user is always the session's. Read only
// (owner's decision, Dec 14): it writes nothing, not even owed points or a missing profile.

export interface GetMeSummaryOptions {
  db: Db;
  actor: Actor;
  input: MeSummaryInput;
  /** AUTHOR_APPLICATIONS_OPEN is "true" (M27). */
  applicationsOpen: boolean;
  now: number;
}

const NO_APPLICATION = { state: "none", reapplyAt: null } as const;

export async function getMeSummary(options: GetMeSummaryOptions): Promise<MeSummaryView> {
  const { db, actor, input, applicationsOpen, now } = options;
  if (actor.kind !== "user") return { signedIn: false };
  const { userId } = actor;
  const { courseIds } = input;
  const [profile, learning, application, ownedCourseIds] = await Promise.all([
    findMyAvatar({ db, userId }),
    getMyCourseSummary({ db, actor, courseIds, now }),
    // Two queries, on every page load: only when the header could offer or show a request.
    applicationsOpen && actor.canApplyAsAuthor ? getApplicationStanding({ db, userId, now }) : NO_APPLICATION,
    listOwnedCourseIds({ db, ownerId: userId, ids: courseIds }),
  ]);
  const withExam = learning.courses.filter((item) => item.examEnabled);
  const withoutExam = learning.courses.filter((item) => !item.examEnabled);
  const [examStatuses, certificateStates] = await Promise.all([
    getExamStatuses({ db, userId, courses: withExam.map((item) => ({ id: item.courseId, examUnlocked: isExamUnlocked(item.view) })), now }),
    getCertificateStates({
      db,
      userId,
      emailVerified: actor.emailVerified,
      // A course finished earlier (a pass, or a claim) counts as every lesson done, as in the claim.
      courses: withoutExam.map((item) => ({ id: item.courseId, lessonsDone: item.view.completedAt !== null || isExamUnlocked(item.view) })),
    }),
  ]);
  const { isAuthor, isAdmin } = actor;
  return toMeSummary({ isAuthor, isAdmin, applicationsOpen, application, profile, learning, examStatuses, certificateStates, courseIds, ownedCourseIds });
}
