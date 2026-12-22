import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { pointEvents } from "#server/db/schema/points";
import { lessonProgress } from "#server/db/schema/progress";
import { pointAwardSteps } from "#server/features/points";
import {
  completeLessonStatement,
  courseActivityStatement,
  insertFirstBeatStatement,
  updateBeatStatement,
} from "#server/features/progress/progress.repository";
import { createAuthorTestDb } from "#server/testing/db";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { buildLearnerCourse, newLearner, T0 } from "./fixtures";
import type { BuiltCourse } from "./fixtures";

// The service reads the row before it writes, so its tests alone would pass without the guards in the SQL. These run
// each guarded statement as a race would leave it (another beat or completion came in after the read) and expect no
// row to change, and the batch, points included, to roll back.

let db: Db;
let course: BuiltCourse;
const userId = "racer";
const learner = { kind: "user", userId, emailVerified: true, isAdmin: false, isAuthor: false } as const;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  course = await buildLearnerCourse({ db, key: "race-course" });
  await newLearner({ db, id: userId });
  await runBatch({ db, steps: [{ statement: courseActivityStatement({ db, userId, courseId: course.courseId, lessonId: course.videoId, now: T0 }) }] });
});

interface RefusedWithPointsOptions {
  step: BatchStep;
  lessonId: string;
}

/** Runs the guarded statement with the lesson's points after it; true if the guard rolled the batch back. */
async function refusedWithPoints(options: RefusedWithPointsOptions) {
  const { step, lessonId } = options;
  try {
    await runBatch({ db, steps: [step, ...pointAwardSteps({ db, courseOwnerId: "author-1", actor: learner, reason: "lesson_done", itemKey: lessonId, now: T0 })] });
    return false;
  } catch (error) {
    if (isBatchGuardError(error)) return true;
    throw error;
  }
}

function rowOf(lessonId: string) {
  return db.select().from(lessonProgress).where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.lessonId, lessonId))).get();
}

async function ledgerSize() {
  return (await db.select().from(pointEvents).where(eq(pointEvents.userId, userId)).all()).length;
}

describe("heartbeat statements", () => {
  it("a first beat changes nothing when another beat already made the row", async () => {
    await insertFirstBeatStatement({ db, userId, courseId: course.courseId, lessonId: course.videoId, positionSeconds: 5, complete: false, now: T0 }).run();
    const second = insertFirstBeatStatement({ db, userId, courseId: course.courseId, lessonId: course.videoId, positionSeconds: 5, complete: true, now: T0 + 1 });
    expect(await refusedWithPoints({ step: { statement: second, expectRows: 1 }, lessonId: course.videoId })).toBe(true);
    expect(await rowOf(course.videoId)).toMatchObject({ lastBeatAt: T0, completedAt: null });
    expect(await ledgerSize()).toBe(0);
  });

  it("a later beat changes nothing when last_beat_at moved since it was read (another tab)", async () => {
    await insertFirstBeatStatement({ db, userId, courseId: course.courseId, lessonId: course.videoId, positionSeconds: 5, complete: false, now: T0 }).run();
    await updateBeatStatement({ db, userId, lessonId: course.videoId, expectedLastBeatAt: T0, positionSeconds: 45, complete: false, now: T0 + 20_000 }).run();
    // This beat read the row before the one above: it still expects last_beat_at = T0.
    const stale = updateBeatStatement({ db, userId, lessonId: course.videoId, expectedLastBeatAt: T0, positionSeconds: 280, complete: true, now: T0 + 21_000 });
    expect(await refusedWithPoints({ step: { statement: stale, expectRows: 1 }, lessonId: course.videoId })).toBe(true);
    expect(await rowOf(course.videoId)).toMatchObject({ videoPositionSeconds: 45, lastBeatAt: T0 + 20_000, completedAt: null });
    expect(await ledgerSize()).toBe(0);
  });

  it("a completing beat changes nothing when the lesson was completed since it was read (carryover)", async () => {
    await insertFirstBeatStatement({ db, userId, courseId: course.courseId, lessonId: course.videoId, positionSeconds: 5, complete: false, now: T0 }).run();
    await db.update(lessonProgress).set({ completedAt: T0 + 1, completedVia: "carryover" }).where(eq(lessonProgress.userId, userId));
    const completing = updateBeatStatement({ db, userId, lessonId: course.videoId, expectedLastBeatAt: T0, positionSeconds: 280, complete: true, now: T0 + 20_000 });
    expect(await refusedWithPoints({ step: { statement: completing, expectRows: 1 }, lessonId: course.videoId })).toBe(true);
    expect(await rowOf(course.videoId)).toMatchObject({ completedVia: "carryover", completedAt: T0 + 1 });
    expect(await ledgerSize()).toBe(0);
  });

  it("matches a null last_beat_at as the expected value", async () => {
    await db.insert(lessonProgress).values({ userId, courseId: course.courseId, lessonId: course.videoId, createdAt: T0, updatedAt: T0 });
    const result = await updateBeatStatement({ db, userId, lessonId: course.videoId, expectedLastBeatAt: null, positionSeconds: 5, complete: false, now: T0 }).run();
    expect(result).toBeDefined();
    expect(await rowOf(course.videoId)).toMatchObject({ videoPositionSeconds: 5, lastBeatAt: T0 });
  });
});

describe("document statement", () => {
  it("changes nothing for a lesson already complete, and its points roll back with it", async () => {
    await completeLessonStatement({ db, userId, courseId: course.courseId, lessonId: course.documentId, via: "document", now: T0 }).run();
    const again = completeLessonStatement({ db, userId, courseId: course.courseId, lessonId: course.documentId, via: "document", now: T0 + 1 });
    expect(await refusedWithPoints({ step: { statement: again, expectRows: 1 }, lessonId: course.documentId })).toBe(true);
    expect(await rowOf(course.documentId)).toMatchObject({ completedAt: T0, completedVia: "document" });
    expect(await ledgerSize()).toBe(0);
  });
});
