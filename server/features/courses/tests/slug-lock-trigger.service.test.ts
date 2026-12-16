import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { lessons } from "#server/db/schema";
import { createTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { getLesson, updateLesson } from "#server/features/courses/lessons.service";
import { authorContext, buildCourse, errorOf } from "./fixtures";

// The lesson slug lock has two guards (decision 0047): the service's check and the lessons_slug_locked trigger. This
// file proves the trigger alone still gives the API's 409 SLUG_LOCKED: the service reads the lesson before the lock
// (a course published in another tab between the read and the write), so only the database can refuse.

const staleRead = vi.hoisted(() => ({ on: false }));

vi.mock("#server/features/courses/lessons.repository", async (importOriginal) => {
  const original = await importOriginal<typeof import("#server/features/courses/lessons.repository")>();
  return {
    ...original,
    findLesson: async (...args: Parameters<typeof original.findLesson>) => {
      const row = await original.findLesson(...args);
      return staleRead.on && row ? { ...row, slugLockedAt: null } : row;
    },
  };
});

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
  staleRead.on = false;
});

describe("lesson slug lock: the trigger behind the service check", () => {
  it("refuses a slug change the service didn't see as locked with 409 SLUG_LOCKED and saves nothing", async () => {
    const context = authorContext(db);
    const { documentId } = await buildCourse(db);
    const before = await getLesson({ db, id: documentId });
    await db.update(lessons).set({ slugLockedAt: 1 }).where(eq(lessons.id, documentId));

    staleRead.on = true;
    const refused = await errorOf(updateLesson({
      ...context,
      files: createMemoryFileStore().store,
      input: { id: documentId, expectedVersion: before.version, title: "Renamed", durationSeconds: 600, slug: "moved" },
    }));
    staleRead.on = false;

    expect(refused).toMatchObject({ code: "SLUG_LOCKED", status: 409 });
    expect(await getLesson({ db, id: documentId })).toMatchObject({ slug: before.slug, title: before.title, version: before.version });
  });
});
