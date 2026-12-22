import * as v from "valibot";
import { catalogSearchSchema } from "#shared/catalog";
import { slugSchema } from "#shared/courses";
import { contractBase } from "./base";

// The public catalog (plan M6): anyone, signed in or not. Published courses only. Sent as GET, so server-rendered
// pages can call it from inside the Worker (a POST without an Origin header is refused by the origin check), and
// so it changes nothing by design.

export const catalogCategoryViewSchema = v.object({
  name: v.string(),
  slug: v.string(),
});

export const catalogCourseViewSchema = v.object({
  /** The course's id: its page is /courses/<id> (courseHref). */
  id: v.string(),
  title: v.string(),
  summary: v.string(),
  coverUrl: v.nullable(v.string()),
  category: catalogCategoryViewSchema,
  /** The course owner's public name (M27); null if they have none yet. Never the account's own name. */
  authorName: v.nullable(v.string()),
  /** Lessons a learner can open: live lessons in live sections, without quiz lessons that have no questions. */
  lessonCount: v.number(),
  /** Sum of those lessons' durations. */
  estimatedSeconds: v.number(),
});

export const catalogListInputSchema = v.strictObject({
  /** A category slug. An unknown slug finds nothing. */
  category: v.optional(slugSchema),
  /** Part of a course title, at most 40 characters, any case. */
  q: v.optional(catalogSearchSchema),
});

export const catalogListViewSchema = v.object({
  /** Categories with at least one published course, for the filter. */
  categories: v.array(catalogCategoryViewSchema),
  /** Matching published courses, newest first. */
  courses: v.array(catalogCourseViewSchema),
});

export type CatalogCategoryView = v.InferOutput<typeof catalogCategoryViewSchema>;
export type CatalogCourseView = v.InferOutput<typeof catalogCourseViewSchema>;
export type CatalogListInput = v.InferOutput<typeof catalogListInputSchema>;
export type CatalogListView = v.InferOutput<typeof catalogListViewSchema>;

export const catalogContract = {
  list: contractBase
    .meta({ policy: "catalog.list" })
    .route({ method: "GET" })
    .input(catalogListInputSchema)
    .output(catalogListViewSchema),
};
