import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { courses } from "#server/db/schema/courses";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { createCategory } from "#server/features/courses/categories.service";
import { checkCoursePackage, importCourse } from "#server/features/courses/course-import.service";
import { getCourseView } from "#server/features/courses/courses.service";
import { zipOf } from "./course-files";
import type { FolderFiles } from "./course-files";
import { authorContext } from "./fixtures";

// The example course folder that `pnpm format:build` writes (public/course-format/example) must pass the check and
// import, or agents copy a broken start. Zipped as an author would: one wrapper folder.

const EXAMPLE = resolve(process.cwd(), "public/course-format/example");

function exampleZip() {
  const files: FolderFiles = {};
  for (const entry of readdirSync(EXAMPLE, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = relative(EXAMPLE, resolve(entry.parentPath, entry.name));
    files[`example/${path}`] = new Uint8Array(readFileSync(resolve(EXAMPLE, path)));
  }
  return zipOf(files);
}

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("the public example course", () => {
  it("passes the check with nothing ignored", async () => {
    const result = await checkCoursePackage({ bytes: exampleZip() });
    expect(result.problems).toEqual([]);
    expect(result).toMatchObject({ ok: true, ignoredFiles: [], course: { title: "Intro to SQL", sections: 2, lessons: 4, images: 2 } });
  });

  it("imports as a draft that only needs publishing", async () => {
    await createCategory({ ...authorContext(db), input: { name: "Databases", slug: "databases" } });
    const result = await importCourse({ ...authorContext(db), files: createMemoryFileStore().store, bytes: exampleZip() });
    expect(result.notes).toEqual({ unmatchedCategory: null, publishProblems: [], ignoredFiles: [] });
    expect((await db.select().from(courses).where(eq(courses.id, result.courseId)).get())?.status).toBe("draft");
    const view = await getCourseView({ db, actorId: "author-1", id: result.courseId });
    expect(view.sections.flatMap((section) => section.lessons.map((lesson) => lesson.type))).toEqual(["document", "video", "quiz", "document"]);
  });
});
