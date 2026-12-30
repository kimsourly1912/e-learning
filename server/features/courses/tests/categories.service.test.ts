import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { createCategory, deleteCategory, listCategories, listCategoriesForAdmin, reorderCategories, updateCategory } from "#server/features/courses/categories.service";
import { createCourse, updateCourse } from "#server/features/courses/courses.service";
import { authorContext, errorOf } from "./fixtures";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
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

  it("saves a new order at once, moves every version on, and records it", async () => {
    const context = authorContext(db);
    const ids: string[] = [];
    for (const slug of ["a", "b", "c"]) ids.push((await createCategory({ ...context, input: { name: slug, slug, sortOrder: 7 } })).id);
    const [a, b, c] = ids as [string, string, string];
    const answer = await reorderCategories({ ...context, input: { categories: [c, a, b].map((id) => ({ id, expectedVersion: 1 })) } });
    expect(answer.map(({ slug, sortOrder, version }) => [slug, sortOrder, version])).toEqual([["c", 0, 2], ["a", 1, 2], ["b", 2, 2]]);
    const events = await db.select().from(auditEvents).where(eq(auditEvents.action, "category.reorder")).all();
    expect(events).toHaveLength(1);
  });

  it("an order from a stale list, or with one stale version, gets 409 and changes nothing", async () => {
    const context = authorContext(db);
    const a = await createCategory({ ...context, input: { name: "A", slug: "a", sortOrder: 0 } });
    const b = await createCategory({ ...context, input: { name: "B", slug: "b", sortOrder: 1 } });
    const reorder = (categories: { id: string; expectedVersion: number }[]) => errorOf(reorderCategories({ ...context, input: { categories } }));
    const conflict = { code: "VERSION_CONFLICT", status: 409 };
    expect(await reorder([{ id: b.id, expectedVersion: 1 }])).toMatchObject(conflict);
    expect(await reorder([{ id: b.id, expectedVersion: 1 }, { id: b.id, expectedVersion: 1 }])).toMatchObject(conflict);
    await updateCategory({ ...context, input: { id: a.id, expectedVersion: 1, name: "A2", slug: "a", sortOrder: 0 } });
    expect(await reorder([{ id: b.id, expectedVersion: 1 }, { id: a.id, expectedVersion: 1 }])).toMatchObject(conflict);
    expect((await listCategories({ db })).map(({ slug, version }) => [slug, version])).toEqual([["a", 2], ["b", 1]]);
    expect(await db.select().from(auditEvents).where(eq(auditEvents.action, "category.reorder")).all()).toEqual([]);
  });

  it("a category a course uses can't be deleted (409 CATEGORY_IN_USE)", async () => {
    const context = authorContext(db);
    const data = await createCategory({ ...context, input: { name: "Data", slug: "data" } });
    const course = await createCourse({ ...context, input: { title: "SQL" } });
    await updateCourse({ ...context, input: { id: course.id, expectedVersion: 1, title: "SQL", summary: "", description: "", categoryId: data.id } });
    expect(await errorOf(deleteCategory({ ...context, input: { id: data.id, expectedVersion: 1 } }))).toMatchObject({ code: "CATEGORY_IN_USE", status: 409 });
    await createCategory({ ...context, input: { name: "Empty", slug: "empty", sortOrder: 1 } });
    expect((await listCategoriesForAdmin({ db })).map(({ slug, courseCount }) => [slug, courseCount])).toEqual([["data", 1], ["empty", 0]]);
  });
});
