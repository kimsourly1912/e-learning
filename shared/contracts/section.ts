import * as v from "valibot";
import { expectedVersionSchema, idSchema, sectionTitleSchema } from "#shared/courses";
import { contractBase } from "./base";
import { courseViewSchema } from "./course";

// Sections, author-only. Every write returns the whole course again, so the outline and every version the page
// holds stay current after the author's own change.

export const sectionCreateInputSchema = v.strictObject({ courseId: idSchema, title: sectionTitleSchema });

export const sectionUpdateInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  title: sectionTitleSchema,
});

export const sectionRemoveInputSchema = v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema });

/** The course's whole live section list in the new order, with the course version the author loaded. */
export const sectionReorderInputSchema = v.strictObject({
  courseId: idSchema,
  expectedVersion: expectedVersionSchema,
  sectionIds: v.pipe(v.array(idSchema), v.minLength(1), v.maxLength(200)),
});

export type SectionCreateInput = v.InferOutput<typeof sectionCreateInputSchema>;
export type SectionUpdateInput = v.InferOutput<typeof sectionUpdateInputSchema>;
export type SectionRemoveInput = v.InferOutput<typeof sectionRemoveInputSchema>;
export type SectionReorderInput = v.InferOutput<typeof sectionReorderInputSchema>;

export const sectionContract = {
  create: contractBase.meta({ policy: "section.create" }).input(sectionCreateInputSchema).output(courseViewSchema),
  update: contractBase.meta({ policy: "section.update" }).input(sectionUpdateInputSchema).output(courseViewSchema),
  remove: contractBase.meta({ policy: "section.remove" }).input(sectionRemoveInputSchema).output(courseViewSchema),
  reorder: contractBase.meta({ policy: "section.reorder" }).input(sectionReorderInputSchema).output(courseViewSchema),
};
