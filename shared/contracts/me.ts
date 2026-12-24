import * as v from "valibot";
import { APPLICATION_STATES } from "#shared/authors";
import { idSchema } from "#shared/courses";
import { CERTIFICATE_CLAIM_STATES } from "#shared/exams";
import { AVATAR_IDS } from "#shared/profiles";
import { contractBase } from "./base";
import type { ExamStatus } from "./exam";

// The signed-in summary (redesign group 2): one call the browser makes after a page loads, because public pages are
// cached and carry no per-learner data. It feeds the header chip and avatar, the progress bars on course cards, the
// signed-in home's "Continue learning" and the course page's progress panel. Every value is the session user's own;
// the course ids sent are only a filter.

/** At most this many course ids per call; a longer page sends them in pieces. */
export const ME_SUMMARY_MAX_COURSES = 50;

export const meSummaryInputSchema = v.strictObject({
  courseIds: v.pipe(v.array(idSchema), v.maxLength(ME_SUMMARY_MAX_COURSES)),
});

/** The exam page's states without the owner's "preview" (an author starts no course of their own, so has no progress there). */
export const ME_EXAM_STATUSES = ["locked", "ready", "waiting", "open", "passed"] as const satisfies readonly ExamStatus[];

export const meCourseProgressSchema = v.object({
  courseId: v.string(),
  lessonCount: v.number(),
  completedCount: v.number(),
  /** The visible lessons the caller has done, in outline order (the course page's ticks); completedCount of them. */
  completedLessonIds: v.array(v.string()),
  percentDone: v.number(),
  /** The course's exam switch (M21). Off, there is no exam page to link to. */
  examEnabled: v.boolean(),
  /** With the exam on, the exam page's own state: locked, ready, waiting, open or passed. Null with the exam off. */
  examStatus: v.nullable(v.picklist(ME_EXAM_STATUSES)),
  /**
   * With the exam off (M21), where Get certificate stands: locked (lessons left), needs_name, verify_email, ready, or
   * issued with the certificate's id. Null with the exam on.
   */
  certificate: v.nullable(v.object({ state: v.picklist(CERTIFICATE_CLAIM_STATES), certificateId: v.nullable(v.string()) })),
  /** Where "Continue" goes; null when the course has no lessons now. */
  continueLessonId: v.nullable(v.string()),
});

export const meContinueSchema = v.object({
  courseId: v.string(),
  title: v.string(),
  coverUrl: v.nullable(v.string()),
  lessonId: v.string(),
  /** The lesson's address (lessonHref). */
  href: v.string(),
  percentDone: v.number(),
});

export const meSummaryViewSchema = v.variant("signedIn", [
  v.object({ signedIn: v.literal(false) }),
  v.object({
    signedIn: v.literal(true),
    /** Shows the header's "Author area" link. A hint only: every author call checks the session on the server. */
    isAuthor: v.boolean(),
    /** Shows the header's "Admin" link. A hint only, like isAuthor. */
    isAdmin: v.boolean(),
    /** Author applications are switched on (M27). Off: show no "Become an author" link. */
    applicationsOpen: v.boolean(),
    /** The caller's own request to become an author. An approved or withdrawn one counts as none. */
    applicationStatus: v.picklist(APPLICATION_STATES),
    /** After a rejection, when the caller may apply again (UTC ms); null when there is no wait now. */
    reapplyAt: v.nullable(v.number()),
    /** The header avatar: the preset (its SVG) and the nickname. Null only if the profile wasn't made yet (rare). */
    profile: v.nullable(v.object({ nickname: v.string(), avatarId: v.picklist(AVATAR_IDS) })),
    /**
     * Null only when there is nothing to show. An author earns points on other authors' courses (M27). Read only: points earned before email verification
     * show once My learning pays them, so this total can be lower until then.
     */
    points: v.nullable(v.object({ totalPoints: v.number(), currentStreak: v.number() })),
    /** The most recently active course in progress, to resume. */
    continueLearning: v.nullable(meContinueSchema),
    /** The asked-for courses this learner started and may study, in the order asked. Others are left out. */
    courses: v.array(meCourseProgressSchema),
    /** The asked-for courses the caller owns. A hint for what to offer (no "Report this course"): the server checks each call. */
    ownedCourseIds: v.array(v.string()),
  }),
]);

export type MeSummaryInput = v.InferOutput<typeof meSummaryInputSchema>;
export type MeSummaryView = v.InferOutput<typeof meSummaryViewSchema>;
export type MeCourseProgress = v.InferOutput<typeof meCourseProgressSchema>;

export const meContract = {
  /**
   * Anyone: a visitor gets `{ signedIn: false }`, never an error. Writes nothing. POST (never cached: `private, no-store`). Under the
   * per-user API rate limit like every call.
   */
  summary: contractBase.meta({ policy: "me.summary" }).input(meSummaryInputSchema).output(meSummaryViewSchema),
};
