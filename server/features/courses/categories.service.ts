import type { CategoryCreateInput, CategoryDeleteInput, CategoryUpdateInput } from "#shared/contracts/category";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation, isUniqueViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import {
  deleteCategoryStatement,
  findCategory,
  insertCategoryStatement,
  listCategoryRows,
  updateCategoryStatement,
} from "./categories.repository";
import {
  categoryInUseError,
  categoryNameTakenError,
  categoryNotFoundError,
  slugTakenError,
  versionConflictError,
} from "./courses.errors";
import { toCategoryView } from "./courses.mappers";
import type { AuthorContext } from "./courses.types";

export async function listCategories(options: { db: Db }) {
  const { db } = options;
  return (await listCategoryRows(db)).map(toCategoryView);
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
