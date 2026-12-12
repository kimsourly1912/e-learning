import * as v from "valibot";
import { NICKNAME_MAX, NICKNAME_MIN } from "#shared/profiles";
import { contractBase } from "./base";

// Nickname reports (plan M12; spec "Leaderboard": a report button flags a bad nickname, the author reviews). A report
// names the nickname shown on the board, never a user id: the server finds the learner who holds it.

export const reportCreateInputSchema = v.strictObject({
  nickname: v.pipe(v.string(), v.trim(), v.minLength(NICKNAME_MIN), v.maxLength(NICKNAME_MAX)),
});

export const reportCreateResultSchema = v.object({ reported: v.literal(true) });

export const REPORT_ACTIONS = ["dismiss", "reset"] as const;

export const reportResolveInputSchema = v.strictObject({
  /** Any open report of the group (report.listOpen gives the oldest one's id). */
  reportId: v.pipe(v.string(), v.uuid("Not a valid id")),
  /** dismiss: the nickname is fine. reset: replace it with a starting nickname like Learner4821. */
  action: v.picklist(REPORT_ACTIONS),
});

export const reportResolveResultSchema = v.object({
  status: v.picklist(["dismissed", "actioned"]),
  /** How many open reports of that learner's nickname this closed (every reporter's). */
  resolvedCount: v.number(),
  /** The learner's new nickname after a reset, else null. */
  newNickname: v.nullable(v.string()),
});

/** One line of the review queue: the open reports of one learner's nickname, grouped. */
export const openReportSchema = v.object({
  /** The oldest open report's id, for report.resolve. */
  reportId: v.string(),
  /** The nickname as reported. */
  nickname: v.string(),
  /** False when the learner has changed it since: a reset is then refused (409 NICKNAME_CHANGED); dismiss it. */
  stillInUse: v.boolean(),
  reportCount: v.number(),
  firstReportedAt: v.number(),
  lastReportedAt: v.number(),
});

export const openReportsViewSchema = v.object({
  /** Oldest first, at most 100 groups. */
  reports: v.array(openReportSchema),
});

export type ReportCreateInput = v.InferOutput<typeof reportCreateInputSchema>;
export type ReportResolveInput = v.InferOutput<typeof reportResolveInputSchema>;
export type ReportResolveResult = v.InferOutput<typeof reportResolveResultSchema>;
export type OpenReport = v.InferOutput<typeof openReportSchema>;
export type OpenReportsView = v.InferOutput<typeof openReportsViewSchema>;

export const reportContract = {
  /**
   * Verified learners. 404 NICKNAME_NOT_FOUND when no learner holds it, 400 REPORT_SELF for your own, 409
   * ALREADY_REPORTED when you reported that nickname of that learner before. 5 a minute per learner (429).
   */
  create: contractBase.meta({ policy: "report.create" }).input(reportCreateInputSchema).output(reportCreateResultSchema),
  /** The author: the review queue. */
  listOpen: contractBase.meta({ policy: "report.listOpen" }).output(openReportsViewSchema),
  /**
   * The author. Closes every open report of that learner's nickname. 404 REPORT_NOT_FOUND, 409 REPORT_RESOLVED when
   * it was already closed, 409 NICKNAME_CHANGED on a reset when the learner no longer holds the reported nickname.
   */
  resolve: contractBase.meta({ policy: "report.resolve" }).input(reportResolveInputSchema).output(reportResolveResultSchema),
};
