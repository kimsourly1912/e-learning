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

/** Most lessons one arrange may hold, like a section's lesson reorder. */
export const ARRANGE_LESSONS_MAX = 500;

/**
 * The whole outline in its new order, from the reorder board: every live section, each with every live lesson it
 * should hold, in order. A lesson may change section. Guarded by the course version the author loaded.
 */
export const sectionArrangeInputSchema = v.strictObject({
  courseId: idSchema,
  expectedVersion: expectedVersionSchema,
  sections: v.pipe(
    v.array(v.strictObject({ id: idSchema, lessonIds: v.pipe(v.array(idSchema), v.maxLength(ARRANGE_LESSONS_MAX)) })),
    v.minLength(1),
    v.maxLength(200),
    v.check((sections) => sections.reduce((sum, section) => sum + section.lessonIds.length, 0) <= ARRANGE_LESSONS_MAX),
  ),
});

export type SectionCreateInput = v.InferOutput<typeof sectionCreateInputSchema>;
export type SectionArrangeInput = v.InferOutput<typeof sectionArrangeInputSchema>;
export type SectionUpdateInput = v.InferOutput<typeof sectionUpdateInputSchema>;
export type SectionRemoveInput = v.InferOutput<typeof sectionRemoveInputSchema>;
export type SectionReorderInput = v.InferOutput<typeof sectionReorderInputSchema>;

export const sectionContract = {
  create: contractBase.meta({ policy: "section.create" }).input(sectionCreateInputSchema).output(courseViewSchema),
  update: contractBase.meta({ policy: "section.update" }).input(sectionUpdateInputSchema).output(courseViewSchema),
  remove: contractBase.meta({ policy: "section.remove" }).input(sectionRemoveInputSchema).output(courseViewSchema),
  reorder: contractBase.meta({ policy: "section.reorder" }).input(sectionReorderInputSchema).output(courseViewSchema),
  /** Sections and lessons in a new order at once (the reorder board). 409 VERSION_CONFLICT if the outline changed. */
  arrange: contractBase.meta({ policy: "section.arrange" }).input(sectionArrangeInputSchema).output(courseViewSchema),
};
