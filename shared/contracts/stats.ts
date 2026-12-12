import * as v from "valibot";
import { contractBase } from "./base";

// Author stats (plan M13; spec "See basic stats"). All time, one row per course plus a total (owner's decision, M13).
// Counts only: no learner ids, names or nicknames. Deleted learners drop out of every number.

const countsSchema = v.object({
  /** Accounts that started the course (opened a lesson). In the totals, each learner once. */
  learners: v.number(),
  /** Done lessons, removed lessons and carried-over videos included. */
  lessonCompletions: v.number(),
  passedTries: v.number(),
  /** Passed or failed tries; open ones are left out. */
  closedTries: v.number(),
  /** passedTries / closedTries as a whole percent, or null when no try has closed. */
  passRatePercent: v.nullable(v.number()),
  /** Learners with a passed try. In the totals, each learner once. */
  passedLearners: v.number(),
});

export const courseStatsSchema = v.object({
  ...countsSchema.entries,
  courseId: v.string(),
  title: v.string(),
  status: v.picklist(["draft", "published", "unpublished"]),
});

export const statsOverviewSchema = v.object({
  /** Every course, drafts too, most recently edited first (as in the author's course list). */
  courses: v.array(courseStatsSchema),
  totals: countsSchema,
});

export type CourseStats = v.InferOutput<typeof courseStatsSchema>;
export type StatsOverview = v.InferOutput<typeof statsOverviewSchema>;

export const statsContract = {
  /** The author. */
  overview: contractBase.meta({ policy: "stats.overview" }).output(statsOverviewSchema),
};
