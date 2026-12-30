import type { CategoryCreateInput, CategoryDeleteInput, CategoryReorderInput, CategoryUpdateInput } from "#shared/contracts/category";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation, isUniqueViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import {
  deleteCategoryStatement,
  findCategory,
  insertCategoryStatement,
  listCategoryNames,
  listCategoryRows,
  listCategoryRowsWithCourseCount,
  reorderCategoriesStatement,
  updateCategoryStatement,
} from "./categories.repository";
import {
  categoryInUseError,
  categoryNameTakenError,
  categoryNotFoundError,
  slugTakenError,
  staleOrderError,
  versionConflictError,
} from "./courses.errors";
import { toAdminCategoryItem, toCategoryView } from "./courses.mappers";
import type { AuthorContext } from "./courses.types";
import { sameIds } from "./order.rules";

export async function listCategories(options: { db: Db }) {
  const { db } = options;
  return (await listCategoryRows(db)).map(toCategoryView);
}

export async function getCategoryNames(options: { db: Db; ids: string[] }) {
  const rows = options.ids.length === 0 ? [] : await listCategoryNames(options);
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** The admin's list. The counts take in drafts, so only an admin call may answer with it. */
export async function listCategoriesForAdmin(options: { db: Db }) {
  const { db } = options;
  return (await listCategoryRowsWithCourseCount(db)).map(toAdminCategoryItem);
}

/** Duplicate names and slugs are refused by the unique indexes; this turns them into clear 409s. */
function uniqueError(error: unknown) {
  if (isUniqueViolation({ error, indexName: "categories.slug" })) return slugTakenError();
  if (isUniqueViolation({ error, indexName: "categories_name_unique" })) return categoryNameTakenError();
  return undefined;
}

interface ConflictOrMissingOptions {
  db: Db;
  id: string;
}

async function conflictOrMissing(options: ConflictOrMissingOptions) {
  const { db, id } = options;
  const row = await findCategory({ db, id });
  return row ? versionConflictError(row.version) : categoryNotFoundError();
}

export interface CreateCategoryOptions extends AuthorContext {
  input: CategoryCreateInput;
}

export async function createCategory(options: CreateCategoryOptions) {
  const { db, actorId, requestId, now, input } = options;
  const id = newId();
  try {
    await runBatch({
      db,
      steps: [
        { statement: insertCategoryStatement({ db, id, name: input.name, slug: input.slug, sortOrder: input.sortOrder ?? 0, now }) },
        { statement: auditEventStatement({ db, actorId, action: "category.create", targetType: "category", targetId: id, requestId, now }) },
      ],
    });
  } catch (error) {
    throw uniqueError(error) ?? error;
  }
  const row = await findCategory({ db, id });
  if (!row) throw new Error("Category missing right after insert");
  return toCategoryView(row);
}

export interface UpdateCategoryOptions extends AuthorContext {
  input: CategoryUpdateInput;
}

export async function updateCategory(options: UpdateCategoryOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { id, expectedVersion, name, slug, sortOrder } = input;
  try {
    await runBatch({
      db,
      steps: [
        { statement: updateCategoryStatement({ db, id, expectedVersion, changes: { name, slug, sortOrder }, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action: "category.update", targetType: "category", targetId: id, requestId, now }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw await conflictOrMissing({ db, id });
    throw uniqueError(error) ?? error;
  }
  const row = await findCategory({ db, id });
  if (!row) throw categoryNotFoundError();
  return toCategoryView(row);
}

export interface ReorderCategoriesOptions extends AuthorContext {
  input: CategoryReorderInput;
}

/** Saves the whole order. The list must be exactly the categories there are, at the versions the admin saw; else 409. */
export async function reorderCategories(options: ReorderCategoriesOptions) {
  const { db, actorId, requestId, now, input } = options;
  const order = input.categories;
  const current = await listCategoryRows(db);
  if (!sameIds({ current: current.map((row) => row.id), proposed: order.map((item) => item.id) })) throw staleOrderError();
  try {
    await runBatch({
      db,
      steps: [
        { statement: reorderCategoriesStatement({ db, order, now }), expectRows: order.length },
        // The target is the list, not one category.
        {
          statement: auditEventStatement({
            db, actorId, action: "category.reorder", targetType: "category", targetId: "all", metadata: { categories: order.length }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw staleOrderError();
    throw error;
  }
  return listCategoriesForAdmin({ db });
}

export interface DeleteCategoryOptions extends AuthorContext {
  input: CategoryDeleteInput;
}

/** A category a course uses can't be deleted: the restrict key refuses it (409 CATEGORY_IN_USE). */
export async function deleteCategory(options: DeleteCategoryOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { id, expectedVersion } = input;
  try {
    await runBatch({
      db,
      steps: [
        { statement: deleteCategoryStatement({ db, id, expectedVersion }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action: "category.delete", targetType: "category", targetId: id, requestId, now }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw await conflictOrMissing({ db, id });
    if (isForeignKeyViolation(error)) throw categoryInUseError();
    throw error;
  }
  return { ok: true as const };
}
