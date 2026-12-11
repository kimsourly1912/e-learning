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

export const categoryDeleteInputSchema = v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema });

export type CategoryView = v.InferOutput<typeof categoryViewSchema>;
export type CategoryCreateInput = v.InferOutput<typeof categoryCreateInputSchema>;
export type CategoryUpdateInput = v.InferOutput<typeof categoryUpdateInputSchema>;
export type CategoryDeleteInput = v.InferOutput<typeof categoryDeleteInputSchema>;

export const categoryContract = {
  list: contractBase.meta({ policy: "category.list" }).output(v.array(categoryViewSchema)),
  create: contractBase.meta({ policy: "category.create" }).input(categoryCreateInputSchema).output(categoryViewSchema),
  update: contractBase.meta({ policy: "category.update" }).input(categoryUpdateInputSchema).output(categoryViewSchema),
  delete: contractBase
    .meta({ policy: "category.delete" })
    .input(categoryDeleteInputSchema)
    .output(v.object({ ok: v.literal(true) })),
};
