import type { MeSummaryInput, MeSummaryView } from "#shared/contracts/me";
import type { Actor } from "#server/auth/actor";
import { getExamStatuses } from "#server/features/exams";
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
  now: number;
}

export async function getMeSummary(options: GetMeSummaryOptions): Promise<MeSummaryView> {
  const { db, actor, input, now } = options;
  if (actor.kind !== "user") return { signedIn: false };
  const { userId } = actor;
  const { courseSlugs } = input;
  const [profile, learning] = await Promise.all([
    findMyAvatar({ db, userId }),
    getMyCourseSummary({ db, actor, courseSlugs, now }),
  ]);
  const examStatuses = await getExamStatuses({
    db,
    userId,
    courses: learning.courses.map((item) => ({ id: item.courseId, examUnlocked: isExamUnlocked(item.view) })),
    now,
  });
  return toMeSummary({ isAuthor: actor.isAuthor, profile, learning, examStatuses, courseSlugs });
}
