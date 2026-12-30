import { and, asc, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { categories } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch.

export type CategoryRow = typeof categories.$inferSelect;

export function listCategoryRows(db: Db) {
  return db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)).all();
}

/**
 * The list with how many courses use each one: the live course or its open update, each course once.
 * Names are written out: drizzle drops the table name of a column in a select from one table, and `id` would then be the
 * inner one.
 */
export function listCategoryRowsWithCourseCount(db: Db) {
  return db
    .select({
      ...getTableColumns(categories),
      courseCount: sql<number>`(select count(*) from (
        select courses.id from courses where courses.category_id = categories.id
        union
        select course_updates.course_id from course_updates where course_updates.category_id = categories.id
      ))`,
    })
    .from(categories)
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all();
}

export type CategoryCountRow = Awaited<ReturnType<typeof listCategoryRowsWithCourseCount>>[number];

export function findCategory(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(categories).where(eq(categories.id, id)).get();
}

export function listCategoryNames(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  return db.select({ id: categories.id, name: categories.name }).from(categories)
    .where(inArray(categories.id, sql`(select value from json_each(${JSON.stringify(ids)}))`)).all();
}

export interface InsertCategoryOptions {
  db: Db;
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  now: number;
}

export function insertCategoryStatement(options: InsertCategoryOptions) {
  const { db, id, name, slug, sortOrder, now } = options;
  return db.insert(categories).values({ id, name, slug, sortOrder, createdAt: now, updatedAt: now });
}

export interface UpdateCategoryOptions {
  db: Db;
  id: string;
  expectedVersion: number;
  changes: { name: string; slug: string; sortOrder: number };
  now: number;
}

/** Changes one row only if the version still matches. */
export function updateCategoryStatement(options: UpdateCategoryOptions) {
  const { db, id, expectedVersion, changes, now } = options;
  return db
    .update(categories)
    .set({ ...changes, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(categories.id, id), eq(categories.version, expectedVersion)));
}

export interface ReorderCategoriesOptions {
  db: Db;
  order: readonly { id: string; expectedVersion: number }[];
  now: number;
}

/**
 * Puts each category at its place in the list, only where the version still matches: the caller expects as many rows as
 * the list holds. One JSON parameter, because D1 takes 100 bound parameters.
 */
export function reorderCategoriesStatement(options: ReorderCategoriesOptions) {
  const { db, order, now } = options;
  const items = JSON.stringify(order);
  const sameId = sql`json_extract(item.value, '$.id') = ${categories.id}`;
  return db
    .update(categories)
    .set({
      sortOrder: sql`(select item.key from json_each(${items}) as item where ${sameId})`,
      version: sql`${categories.version} + 1`,
      updatedAt: now,
    })
    .where(sql`exists (select 1 from json_each(${items}) as item where ${sameId} and json_extract(item.value, '$.expectedVersion') = ${categories.version})`);
}

export interface DeleteCategoryOptions {
  db: Db;
  id: string;
  expectedVersion: number;
}

/** The restrict key from courses makes this fail while a course uses the category. */
export function deleteCategoryStatement(options: DeleteCategoryOptions) {
  const { db, id, expectedVersion } = options;
  return db.delete(categories).where(and(eq(categories.id, id), eq(categories.version, expectedVersion)));
}
