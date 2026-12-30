import * as v from "valibot";
import { categoryNameSchema, expectedVersionSchema, idSchema, slugSchema, sortOrderSchema } from "#shared/courses";
import { contractBase } from "./base";

// Categories, written by the author only. M6 adds the public list for the catalog.

export const categoryViewSchema = v.object({
  id: v.string(),
  name: v.string(),
  slug: v.string(),
  sortOrder: v.number(),
  version: v.number(),
});

export const categoryCreateInputSchema = v.strictObject({
  name: categoryNameSchema,
  slug: slugSchema,
  sortOrder: v.optional(sortOrderSchema),
});

export const categoryUpdateInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  name: categoryNameSchema,
  slug: slugSchema,
  sortOrder: sortOrderSchema,
});

/** The admin's list only: the count takes in drafts, which other accounts must not learn about. */
export const adminCategoryItemSchema = v.object({
  ...categoryViewSchema.entries,
  /** Courses that use it, live or in an open update, drafts and archived ones too: while there are any it can't be deleted. */
  courseCount: v.number(),
});

/** Every category in its new order, each with the version the admin saw. */
export const categoryReorderInputSchema = v.strictObject({
  categories: v.pipe(v.array(v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema })), v.minLength(1), v.maxLength(500)),
});

export const categoryDeleteInputSchema = v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema });

export type CategoryView = v.InferOutput<typeof categoryViewSchema>;
export type CategoryCreateInput = v.InferOutput<typeof categoryCreateInputSchema>;
export type CategoryUpdateInput = v.InferOutput<typeof categoryUpdateInputSchema>;
export type AdminCategoryItem = v.InferOutput<typeof adminCategoryItemSchema>;
export type CategoryReorderInput = v.InferOutput<typeof categoryReorderInputSchema>;
export type CategoryDeleteInput = v.InferOutput<typeof categoryDeleteInputSchema>;

export const categoryContract = {
  list: contractBase.meta({ policy: "category.list" }).output(v.array(categoryViewSchema)),
  create: contractBase.meta({ policy: "category.create" }).input(categoryCreateInputSchema).output(categoryViewSchema),
  update: contractBase.meta({ policy: "category.update" }).input(categoryUpdateInputSchema).output(categoryViewSchema),
  /** Saves the whole order at once. 409 VERSION_CONFLICT when the list, or any category in it, changed meanwhile. */
  reorder: contractBase.meta({ policy: "category.reorder" }).input(categoryReorderInputSchema).output(v.array(adminCategoryItemSchema)),
  delete: contractBase
    .meta({ policy: "category.delete" })
    .input(categoryDeleteInputSchema)
    .output(v.object({ ok: v.literal(true) })),
};
