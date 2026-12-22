import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { LIVE_CONTENT } from "#server/features/courses/content-target";
import { createAuthorTestDb } from "#server/testing/db";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db, Statement } from "#server/utils/db";
import { deleteCategoryStatement, updateCategoryStatement } from "#server/features/courses/categories.repository";
import { createCategory } from "#server/features/courses/categories.service";
import { deleteDraftCourseStatement, updateCourseStatement } from "#server/features/courses/courses.repository";
import { getCourseView } from "#server/features/courses/courses.service";
import {
  deleteLessonStatement,
  setLessonOrderStatement,
  softRemoveLessonStatement,
  updateLessonStatement,
} from "#server/features/courses/lessons.repository";
import {
  deleteSectionStatement,
  setSectionOrderStatement,
  softRemoveSectionStatement,
  touchLiveSectionStatement,
  updateSectionStatement,
} from "#server/features/courses/sections.repository";
import { createSection } from "#server/features/courses/sections.service";
import { authorContext, buildCourse, NOW } from "#server/features/courses/tests/fixtures";

// The services check versions before they write, so their tests alone would pass without the guards in the SQL.
// These run each guarded statement directly with a stale version (or the wrong parent) and expect zero rows,
// which is what catches a save that races another tab between the read and the batch.

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

async function changesNothing(statement: Statement) {
  try {
    await runBatch({ db, steps: [{ statement, expectRows: 1 }] });
  } catch (error) {
    if (isBatchGuardError(error)) return true;
    throw error;
  }
  return false;
}

describe("guarded statements", () => {
  it("a stale version changes no row", async () => {
    const { courseId, sectionId, videoId } = await buildCourse({ db });
    const category = await createCategory({ ...authorContext(db), input: { name: "Data", slug: "data" } });
    const stale = { db, expectedVersion: 99, now: NOW };

    expect(await changesNothing(updateCategoryStatement({ ...stale, id: category.id, changes: { name: "X", slug: "x", sortOrder: 0 } }))).toBe(true);
    expect(await changesNothing(deleteCategoryStatement({ ...stale, id: category.id }))).toBe(true);
    expect(await changesNothing(updateCourseStatement({ ...stale, id: courseId, changes: { title: "X" } }))).toBe(true);
    expect(await changesNothing(deleteDraftCourseStatement({ ...stale, id: courseId }))).toBe(true);
    expect(await changesNothing(updateSectionStatement({ target: LIVE_CONTENT, ...stale, id: sectionId, title: "X" }))).toBe(true);
    expect(await changesNothing(deleteSectionStatement({ target: LIVE_CONTENT, ...stale, id: sectionId }))).toBe(true);
    expect(await changesNothing(softRemoveSectionStatement({ ...stale, id: sectionId }))).toBe(true);
    expect(await changesNothing(updateLessonStatement({ target: LIVE_CONTENT, ...stale, id: videoId, changes: { title: "X" } }))).toBe(true);
    expect(await changesNothing(deleteLessonStatement({ target: LIVE_CONTENT, ...stale, id: videoId }))).toBe(true);
    expect(await changesNothing(softRemoveLessonStatement({ ...stale, id: videoId }))).toBe(true);

    // The current version changes exactly one row.
    expect(await changesNothing(updateLessonStatement({ target: LIVE_CONTENT, db, id: videoId, expectedVersion: 1, changes: { title: "X" }, now: NOW }))).toBe(false);
  });

  it("only a draft course can be deleted", async () => {
    const { courseId } = await buildCourse({ db });
    const { version } = await getCourseView({ db, actorId: "author-1", id: courseId });
    const category = await createCategory({ ...authorContext(db), input: { name: "Data", slug: "data" } });
    await runBatch({ db, steps: [{ statement: updateCourseStatement({ db, id: courseId, expectedVersion: version, changes: { categoryId: category.id }, now: NOW }), expectRows: 1 }] });
    await db.run(sql.raw(`update courses set status = 'published', published_at = ${NOW} where id = '${courseId}'`));
    expect(await changesNothing(deleteDraftCourseStatement({ db, id: courseId, expectedVersion: version + 1 }))).toBe(true);
  });

  it("order and live checks refuse another parent or a removed section", async () => {
    const context = authorContext(db);
    const { courseId, sectionId, videoId } = await buildCourse({ db });
    const other = await buildCourse({ db, title: "other" });
    expect(await changesNothing(setLessonOrderStatement({ target: LIVE_CONTENT, db, id: videoId, sectionId: other.sectionId, sortOrder: 0 }))).toBe(true);
    expect(await changesNothing(setSectionOrderStatement({ target: LIVE_CONTENT, db, id: sectionId, courseId: other.courseId, sortOrder: 0 }))).toBe(true);
    expect(await changesNothing(touchLiveSectionStatement({ target: LIVE_CONTENT, db, id: sectionId, courseId: other.courseId, now: NOW }))).toBe(true);

    const withSecond = await createSection({ ...context, input: { courseId, title: "Second" } });
    const second = withSecond.sections[1]!;
    await runBatch({ db, steps: [{ statement: softRemoveSectionStatement({ db, id: second.id, expectedVersion: 1, now: NOW }) }] });
    expect(await changesNothing(touchLiveSectionStatement({ target: LIVE_CONTENT, db, id: second.id, courseId, now: NOW }))).toBe(true);
    expect(await changesNothing(setSectionOrderStatement({ target: LIVE_CONTENT, db, id: second.id, courseId, sortOrder: 0 }))).toBe(true);
  });
});
