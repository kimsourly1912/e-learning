import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { createCategory, deleteCategory, listCategories, updateCategory } from "#server/features/courses/categories.service";
import { createCourse, updateCourse } from "#server/features/courses/courses.service";
import { authorContext, errorOf } from "./fixtures";

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

describe("categories", () => {
  it("creates, lists in order, updates and deletes, with an audit event for each", async () => {
    const context = authorContext(db);
    const data = await createCategory({ ...context, input: { name: "Data", slug: "data", sortOrder: 2 } });
    await createCategory({ ...context, input: { name: "Art", slug: "art", sortOrder: 1 } });
    expect((await listCategories({ db })).map((category) => category.slug)).toEqual(["art", "data"]);

    const updated = await updateCategory({ ...context, input: { id: data.id, expectedVersion: 1, name: "Data science", slug: "data-science", sortOrder: 0 } });
    expect(updated).toMatchObject({ name: "Data science", slug: "data-science", version: 2 });

    await deleteCategory({ ...context, input: { id: data.id, expectedVersion: 2 } });
    expect(await listCategories({ db })).toHaveLength(1);
    const actions = (await db.select().from(auditEvents).where(eq(auditEvents.targetId, data.id)).all()).map((event) => event.action);
    expect(actions).toEqual(["category.create", "category.update", "category.delete"]);
  });

  it("a duplicate slug or name (ignoring case) gets 409 from the unique index", async () => {
    const context = authorContext(db);
    await createCategory({ ...context, input: { name: "Data", slug: "data" } });
    expect(await errorOf(createCategory({ ...context, input: { name: "Other", slug: "data" } }))).toMatchObject({ code: "SLUG_TAKEN", status: 409 });
    expect(await errorOf(createCategory({ ...context, input: { name: "DATA", slug: "data-2" } }))).toMatchObject({ code: "CATEGORY_NAME_TAKEN", status: 409 });
  });

  it("a stale version gets 409 VERSION_CONFLICT; a missing category 404", async () => {
    const context = authorContext(db);
    const data = await createCategory({ ...context, input: { name: "Data", slug: "data" } });
    await updateCategory({ ...context, input: { id: data.id, expectedVersion: 1, name: "Data 2", slug: "data", sortOrder: 0 } });
    const stale = await errorOf(updateCategory({ ...context, input: { id: data.id, expectedVersion: 1, name: "Data 3", slug: "data", sortOrder: 0 } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: 2 } });
    const missing = await errorOf(deleteCategory({ ...context, input: { id: "0190a000-0000-7000-8000-000000000000", expectedVersion: 1 } }));
    expect(missing).toMatchObject({ code: "CATEGORY_NOT_FOUND", status: 404 });
  });

  it("a category a course uses can't be deleted (409 CATEGORY_IN_USE)", async () => {
    const context = authorContext(db);
    const data = await createCategory({ ...context, input: { name: "Data", slug: "data" } });
    const course = await createCourse({ ...context, input: { title: "SQL", slug: "sql" } });
    await updateCourse({ ...context, input: { id: course.id, expectedVersion: 1, title: "SQL", slug: "sql", summary: "", description: "", categoryId: data.id } });
    expect(await errorOf(deleteCategory({ ...context, input: { id: data.id, expectedVersion: 1 } }))).toMatchObject({ code: "CATEGORY_IN_USE", status: 409 });
  });
});
