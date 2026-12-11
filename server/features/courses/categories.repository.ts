import { and, asc, eq } from "drizzle-orm";
import { categories } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch.

export type CategoryRow = typeof categories.$inferSelect;

export function listCategoryRows(db: Db) {
  return db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)).all();
}

export function findCategory(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(categories).where(eq(categories.id, id)).get();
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
