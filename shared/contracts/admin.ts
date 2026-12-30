import * as v from "valibot";
import { emailSchema } from "#shared/auth";
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES, RETIRED_AUDIT_ACTIONS } from "#shared/audit";
import { decisionReasonSchema, publicNameSchema } from "#shared/authors";
import { COURSE_REPORT_REASONS } from "#shared/course-reports";
import { idSchema } from "#shared/courses";
import { APPLICATION_STATUSES } from "./author";
import { contractBase } from "./base";
import { adminCategoryItemSchema } from "./category";
import { certificateFixNameInputSchema, certificateFixNameResultSchema } from "./certificate";

// The platform admin's calls (M27, decision 0067). Being admin gives no way into another author's course. No call here,
// or anywhere, can make an admin: only `pnpm admin:grant` does. The user and course calls came with M28 (decision 0068).

export const ADMIN_APPLICATIONS_PER_PAGE = 25;
export const ADMIN_USERS_PER_PAGE = 25;
export const ADMIN_COURSES_PER_PAGE = 25;
export const ADMIN_COURSE_REPORTS_PER_PAGE = 50;
export const ADMIN_AUDIT_PER_PAGE = 10;
export const ADMIN_SEARCH_MAX = 100;

/** The longest address mail can be sent to (RFC 5321). */
const ADMIN_EMAIL_MAX = 254;

const versionSchema = v.pipe(v.number(), v.integer(), v.minValue(1));

const adminEmailSchema = v.pipe(emailSchema, v.maxLength(ADMIN_EMAIL_MAX, `An email address has at most ${ADMIN_EMAIL_MAX} characters`));

/** From 1. A page past the end is empty. */
const pageSchema = v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)), 1);
/** Part of a name, title or email. Empty means all. */
const searchSchema = v.optional(v.pipe(v.string(), v.trim(), v.maxLength(ADMIN_SEARCH_MAX)), "");

export const adminApplicationListInputSchema = v.strictObject({ page: pageSchema });

export const adminApplicationItemSchema = v.object({
  id: v.string(),
  status: v.picklist(APPLICATION_STATUSES),
  publicName: v.string(),
  createdAt: v.number(),
  decidedAt: v.nullable(v.number()),
});

export const adminApplicationListViewSchema = v.object({
  /** Waiting ones first, oldest first; then the rest, last changed first. */
  applications: v.array(adminApplicationItemSchema),
  page: v.number(),
  pageCount: v.number(),
  pendingCount: v.number(),
});

export const adminApplicationIdInputSchema = v.strictObject({ id: idSchema });

export const adminApplicationViewSchema = v.object({
  ...adminApplicationItemSchema.entries,
  teaches: v.string(),
  /** Text the applicant typed. Never opened by the server; warn before opening it. */
  sampleUrl: v.nullable(v.string()),
  decisionReason: v.nullable(v.string()),
  version: v.number(),
  account: v.object({
    /** When the account was made, for its age. */
    createdAt: v.number(),
    emailVerified: v.boolean(),
    coursesFinished: v.number(),
  }),
});

const decideEntries = { id: idSchema, expectedVersion: versionSchema };
export const adminApproveInputSchema = v.strictObject({
  ...decideEntries,
  /** Another name than the one in the request, for example when it was taken meanwhile. Left out: the request's. */
  publicName: v.optional(publicNameSchema),
});
export const adminRejectInputSchema = v.strictObject({ ...decideEntries, reason: decisionReasonSchema });

export const adminAuthorLookupInputSchema = v.strictObject({ email: adminEmailSchema });

export const adminAuthorLookupViewSchema = v.object({
  userId: v.string(),
  /** Null until the account's first visit made its profile. */
  nickname: v.nullable(v.string()),
  emailVerified: v.boolean(),
  authorStatus: v.picklist(["none", "active", "revoked"]),
  suspended: v.boolean(),
  /** Why admin.author.grant would refuse the account now (its error code), or null when it may become an author. */
  refusal: v.nullable(v.picklist(["AUTHOR_REVOKED", "ALREADY_AUTHOR", "USER_SUSPENDED", "USER_NOT_VERIFIED"])),
});

export const adminGrantAuthorInputSchema = v.strictObject({
  email: adminEmailSchema,
  /** The name learners see. The author can change it. */
  publicName: publicNameSchema,
});

export const adminGrantAuthorResultSchema = v.object({
  publicName: v.string(),
  /** True when the account had a waiting request, which this approved. */
  closedApplication: v.boolean(),
});

/** Account ids are Better Auth's, so not always a UUID. */
const userIdSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(64));

export const ADMIN_USER_FILTERS = ["admin", "author", "suspended"] as const;

export const adminUserListInputSchema = v.strictObject({
  page: pageSchema,
  /** In the email, the nickname or the public name. */
  search: searchSchema,
  /** `author`: everyone who was made one, revoked ones too. Left out: every account. */
  filter: v.optional(v.picklist(ADMIN_USER_FILTERS)),
});

export const adminUserItemSchema = v.object({
  id: v.string(),
  email: v.string(),
  /** Null until the account's first visit made its profile. */
  nickname: v.nullable(v.string()),
  /** Null unless the account was made an author. */
  publicName: v.nullable(v.string()),
  isAdmin: v.boolean(),
  authorStatus: v.picklist(["none", "active", "revoked"]),
  suspendedAt: v.nullable(v.number()),
  createdAt: v.number(),
  /** Courses they own, drafts included. */
  courseCount: v.number(),
});

export const adminUserListViewSchema = v.object({
  /** Newest account first. */
  users: v.array(adminUserItemSchema),
  page: v.number(),
  pageCount: v.number(),
  total: v.number(),
});

export const adminUserIdInputSchema = v.strictObject({ userId: userIdSchema });

export const adminUserViewSchema = v.object({
  ...adminUserItemSchema.entries,
  suspendedReason: v.nullable(v.string()),
  authorRevokedReason: v.nullable(v.string()),
  /** Their author requests, newest first. */
  applications: v.array(v.object({ ...adminApplicationItemSchema.entries, decisionReason: v.nullable(v.string()) })),
  /** Open nickname reports against them, one entry per nickname, oldest first. Never who reported. */
  openReports: v.array(
    v.object({ nickname: v.string(), reportCount: v.number(), firstReportedAt: v.number(), lastReportedAt: v.number() }),
  ),
});

/** Suspend and revoke. The row keeps the reason; a revoked author reads theirs on /become-an-author. */
export const adminUserActionInputSchema = v.strictObject({ userId: userIdSchema, reason: decisionReasonSchema });
/** Lift and restore take no reason: nobody would read it (decision 0085). */
export const adminUserRestoreInputSchema = v.strictObject({ userId: userIdSchema });

/**
 * What a course is for learners, as one word worked out by the server. `takenDown`: the admin took it down, whatever its
 * status. `hidden`: published, but its author is revoked or suspended. `published`: anyone can open it. Never a draft.
 */
export const ADMIN_COURSE_STATES = ["published", "unpublished", "takenDown", "hidden"] as const;
export type AdminCourseState = (typeof ADMIN_COURSE_STATES)[number];

export const adminCourseListInputSchema = v.strictObject({
  page: pageSchema,
  /** In the title. */
  search: searchSchema,
  state: v.optional(v.picklist(ADMIN_COURSE_STATES)),
  ownerId: v.optional(userIdSchema),
  /** One course, for a link from the audit log. */
  courseId: v.optional(idSchema),
});

export const adminCourseItemSchema = v.object({
  id: v.string(),
  title: v.string(),
  ownerId: v.string(),
  /** The owner's public name. */
  ownerName: v.nullable(v.string()),
  state: v.picklist(ADMIN_COURSE_STATES),
  /** When and why the admin took it down, while it is down. */
  takenDown: v.nullable(v.object({ at: v.number(), reason: v.string() })),
  /** Learners who started it. */
  learners: v.number(),
  /** Send it with takeDown and restore. */
  version: v.number(),
});

export const adminCourseListViewSchema = v.object({
  /** Newest first. Never a draft: being admin shows nobody's draft. */
  courses: v.array(adminCourseItemSchema),
  page: v.number(),
  pageCount: v.number(),
  total: v.number(),
  /** Courses in each state that match the search, the owner and the course asked for, whatever the state asked for. */
  counts: v.object({ published: v.number(), unpublished: v.number(), takenDown: v.number(), hidden: v.number() }),
});

/** A takedown. The owner reads the reason in the author area while the course is down. */
export const adminCourseActionInputSchema = v.strictObject({ id: idSchema, expectedVersion: versionSchema, reason: decisionReasonSchema });
/** A restore takes no reason (decision 0085). */
export const adminCourseRestoreInputSchema = v.strictObject({ id: idSchema, expectedVersion: versionSchema });

export const ADMIN_COURSE_REPORT_STATUSES = ["open", "dismissed", "actioned"] as const;
/** The list shows at most this many notes per course, newest first. */
export const COURSE_REPORT_NOTES_SHOWN = 20;

export const adminCourseReportListInputSchema = v.strictObject({
  page: pageSchema,
  status: v.optional(v.picklist(ADMIN_COURSE_REPORT_STATUSES), "open"),
});

/** The reports of one course with the asked status. Never who reported. */
export const adminCourseReportGroupSchema = v.object({
  courseId: v.string(),
  title: v.string(),
  ownerId: v.string(),
  /** The owner's public name. */
  ownerName: v.nullable(v.string()),
  state: v.picklist(ADMIN_COURSE_STATES),
  /** Send it with course.takeDown. */
  courseVersion: v.number(),
  /** Send it with courseReport.dismiss. */
  reportCount: v.number(),
  /** Most given first. */
  reasons: v.array(v.object({ reason: v.picklist(COURSE_REPORT_REASONS), count: v.number() })),
  /** Text learners typed: show it as text. Newest first, at most COURSE_REPORT_NOTES_SHOWN. */
  notes: v.array(v.object({ reason: v.picklist(COURSE_REPORT_REASONS), note: v.string(), createdAt: v.number() })),
  firstReportedAt: v.number(),
  lastReportedAt: v.number(),
  /** When the last of them was closed; null for open ones. */
  lastResolvedAt: v.nullable(v.number()),
});

export const adminCourseReportListViewSchema = v.object({
  /** One entry per course. Open ones: the longest waiting first. Closed ones: the last closed first. */
  courses: v.array(adminCourseReportGroupSchema),
  page: v.number(),
  pageCount: v.number(),
  /** Courses, not reports. */
  total: v.number(),
});

export const adminCourseReportDismissInputSchema = v.strictObject({
  courseId: idSchema,
  /** The reportCount the admin saw: a report that came since is never closed unread. */
  reportCount: v.pipe(v.number(), v.integer(), v.minValue(1)),
});

export const adminCourseReportDismissResultSchema = v.object({ closedCount: v.number() });

/** Every action the filter takes, in the order of a menu. */
export const AUDIT_FILTER_ACTIONS = [...AUDIT_ACTIONS, ...RETIRED_AUDIT_ACTIONS];

/** A Cambodia calendar date that exists. */
const localDateSchema = v.pipe(
  v.string(),
  v.regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-23"),
  v.check((value) => {
    const time = Date.parse(`${value}T00:00:00Z`);
    return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
  }, "This date doesn't exist"),
);

export const adminAuditListInputSchema = v.pipe(
  v.strictObject({
    page: pageSchema,
    action: v.optional(v.picklist(AUDIT_FILTER_ACTIONS)),
    actorId: v.optional(userIdSchema),
    targetType: v.optional(v.picklist(AUDIT_TARGET_TYPES)),
    targetId: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(64))),
    /** The first and the last day to show, both whole Cambodia days. */
    from: v.optional(localDateSchema),
    to: v.optional(localDateSchema),
  }),
  v.check((input) => input.from === undefined || input.to === undefined || input.from <= input.to, "The first day is after the last day"),
);

export const adminAuditEventSchema = v.object({
  id: v.string(),
  createdAt: v.number(),
  action: v.string(),
  /** `deleted`: show "Deleted account". `script`: show "Owner's script". */
  actor: v.variant("kind", [
    v.object({ kind: v.literal("account"), userId: v.string(), email: v.string(), publicName: v.nullable(v.string()) }),
    v.object({ kind: v.literal("deleted") }),
    v.object({ kind: v.literal("script") }),
  ]),
  targetType: v.string(),
  targetId: v.string(),
  /** A current display name for a category, visible course, or public author profile. */
  targetName: v.nullable(v.string()),
  /** The admin pages can open the target: an account that exists, or a course that exists and has left draft. */
  canOpenTarget: v.boolean(),
});

export const adminAuditListViewSchema = v.object({
  /** Newest first. The metadata is never sent. */
  events: v.array(adminAuditEventSchema),
  page: v.number(),
  pageCount: v.number(),
  total: v.number(),
});

/** Counts only. */
export const adminStatsViewSchema = v.object({
  accounts: v.object({
    total: v.number(),
    verified: v.number(),
    admins: v.number(),
    /** By status: a suspended author is in its status and in `suspended`. */
    activeAuthors: v.number(),
    revokedAuthors: v.number(),
    suspended: v.number(),
  }),
  /**
   * By the author's own status; `takenDown` ones are counted in their status too. `openToLearners` is what anyone can
   * open: published, not taken down, and its owner an active author who isn't suspended.
   */
  courses: v.object({ draft: v.number(), published: v.number(), unpublished: v.number(), takenDown: v.number(), openToLearners: v.number() }),
  /** Accounts that started at least one course. */
  learners: v.number(),
  certificates: v.number(),
  pendingApplications: v.number(),
  /** Reports, not nicknames or courses. */
  openNicknameReports: v.number(),
  openCourseReports: v.number(),
});

export type AdminAuthorLookupInput = v.InferOutput<typeof adminAuthorLookupInputSchema>;
export type AdminAuthorLookupView = v.InferOutput<typeof adminAuthorLookupViewSchema>;
export type AdminCourseReportListInput = v.InferOutput<typeof adminCourseReportListInputSchema>;
export type AdminCourseReportGroup = v.InferOutput<typeof adminCourseReportGroupSchema>;
export type AdminCourseReportListView = v.InferOutput<typeof adminCourseReportListViewSchema>;
export type AdminCourseReportDismissInput = v.InferOutput<typeof adminCourseReportDismissInputSchema>;
export type AdminAuditListInput = v.InferOutput<typeof adminAuditListInputSchema>;
export type AdminAuditEvent = v.InferOutput<typeof adminAuditEventSchema>;
export type AdminAuditListView = v.InferOutput<typeof adminAuditListViewSchema>;
export type AdminStatsView = v.InferOutput<typeof adminStatsViewSchema>;
export type AdminUserListInput = v.InferOutput<typeof adminUserListInputSchema>;
export type AdminUserItem = v.InferOutput<typeof adminUserItemSchema>;
export type AdminUserListView = v.InferOutput<typeof adminUserListViewSchema>;
export type AdminUserView = v.InferOutput<typeof adminUserViewSchema>;
export type AdminUserActionInput = v.InferOutput<typeof adminUserActionInputSchema>;
export type AdminUserRestoreInput = v.InferOutput<typeof adminUserRestoreInputSchema>;
export type AdminCourseListInput = v.InferOutput<typeof adminCourseListInputSchema>;
export type AdminCourseItem = v.InferOutput<typeof adminCourseItemSchema>;
export type AdminCourseListView = v.InferOutput<typeof adminCourseListViewSchema>;
export type AdminCourseActionInput = v.InferOutput<typeof adminCourseActionInputSchema>;
export type AdminCourseRestoreInput = v.InferOutput<typeof adminCourseRestoreInputSchema>;
export type AdminApplicationItem = v.InferOutput<typeof adminApplicationItemSchema>;
export type AdminApplicationListView = v.InferOutput<typeof adminApplicationListViewSchema>;
export type AdminApplicationView = v.InferOutput<typeof adminApplicationViewSchema>;
export type AdminApproveInput = v.InferOutput<typeof adminApproveInputSchema>;
export type AdminRejectInput = v.InferOutput<typeof adminRejectInputSchema>;
export type AdminGrantAuthorInput = v.InferOutput<typeof adminGrantAuthorInputSchema>;

export const adminContract = {
  application: {
    list: contractBase.meta({ policy: "admin.application.list" }).input(adminApplicationListInputSchema).output(adminApplicationListViewSchema),
    /** 404 APPLICATION_NOT_FOUND. */
    get: contractBase.meta({ policy: "admin.application.get" }).input(adminApplicationIdInputSchema).output(adminApplicationViewSchema),
    /**
     * Makes the applicant an author. 404 APPLICATION_NOT_FOUND; 409 APPLICATION_DECIDED; 409 VERSION_CONFLICT with
     * data.currentVersion; 409 ALREADY_AUTHOR, AUTHOR_REVOKED, USER_SUSPENDED or USER_NOT_VERIFIED when the account
     * can't become an author; 400 PUBLIC_NAME_NOT_ALLOWED or PUBLIC_NAME_RESERVED; 409 PUBLIC_NAME_TAKEN (send another publicName).
     */
    approve: contractBase.meta({ policy: "admin.application.approve" }).input(adminApproveInputSchema).output(adminApplicationViewSchema),
    /** The applicant reads the reason. The same errors as approve, without ALREADY_AUTHOR and the names'. */
    reject: contractBase.meta({ policy: "admin.application.reject" }).input(adminRejectInputSchema).output(adminApplicationViewSchema),
  },
  author: {
    /** Who has this email, to confirm the person before a grant. Changes nothing. 404 USER_NOT_FOUND. */
    lookup: contractBase.meta({ policy: "admin.author.lookup" }).input(adminAuthorLookupInputSchema).output(adminAuthorLookupViewSchema),
    /**
     * Makes an account an author by its email, and approves its waiting request if there is one. 404 USER_NOT_FOUND; 409
     * USER_NOT_VERIFIED; 409 ALREADY_AUTHOR; 409 AUTHOR_REVOKED (restore them instead); 409 USER_SUSPENDED; 400
     * PUBLIC_NAME_NOT_ALLOWED or PUBLIC_NAME_RESERVED; 409 PUBLIC_NAME_TAKEN.
     */
    grant: contractBase.meta({ policy: "admin.author.grant" }).input(adminGrantAuthorInputSchema).output(adminGrantAuthorResultSchema),
    /**
     * Takes the author area, keys and device uploads away; their courses leave the catalog and learners in one finish it.
     * Errors as user.suspend; 409 INVALID_STATE unless they are an active author.
     */
    revoke: contractBase.meta({ policy: "admin.author.revoke" }).input(adminUserActionInputSchema).output(adminUserViewSchema),
    /** Errors as user.suspend; 409 INVALID_STATE unless they are a revoked author. */
    restore: contractBase.meta({ policy: "admin.author.restore" }).input(adminUserRestoreInputSchema).output(adminUserViewSchema),
  },
  user: {
    list: contractBase.meta({ policy: "admin.user.list" }).input(adminUserListInputSchema).output(adminUserListViewSchema),
    /** 404 USER_NOT_FOUND. */
    get: contractBase.meta({ policy: "admin.user.get" }).input(adminUserIdInputSchema).output(adminUserViewSchema),
    /**
     * Signs them out everywhere and keeps them out. 403 REAUTH_REQUIRED when the admin signed in over 24 hours ago; 404
     * USER_NOT_FOUND; 403 ADMIN_ACCOUNT for any admin, oneself included; 409 INVALID_STATE when already suspended.
     */
    suspend: contractBase.meta({ policy: "admin.user.suspend" }).input(adminUserActionInputSchema).output(adminUserViewSchema),
    /** The same errors; 409 INVALID_STATE when not suspended. */
    unsuspend: contractBase.meta({ policy: "admin.user.unsuspend" }).input(adminUserRestoreInputSchema).output(adminUserViewSchema),
  },
  course: {
    list: contractBase.meta({ policy: "admin.course.list" }).input(adminCourseListInputSchema).output(adminCourseListViewSchema),
    /**
     * Closes the course to everyone but its author. 403 REAUTH_REQUIRED; 404 COURSE_NOT_FOUND (a draft too); 409
     * INVALID_STATE when already down; 409 VERSION_CONFLICT with data.currentVersion.
     */
    takeDown: contractBase.meta({ policy: "admin.course.takeDown" }).input(adminCourseActionInputSchema).output(adminCourseItemSchema),
    /** The same errors; 409 INVALID_STATE when not taken down. */
    restore: contractBase.meta({ policy: "admin.course.restore" }).input(adminCourseRestoreInputSchema).output(adminCourseItemSchema),
  },
  category: {
    /** The category list with how many courses use each. Writes are in the category contract. */
    list: contractBase.meta({ policy: "admin.category.list" }).output(v.array(adminCategoryItemSchema)),
  },
  courseReport: {
    list: contractBase.meta({ policy: "admin.courseReport.list" }).input(adminCourseReportListInputSchema).output(adminCourseReportListViewSchema),
    /**
     * Closes every open report of the course: nothing is wrong with it. 409 REPORT_RESOLVED when none is open; 409
     * REPORTS_CHANGED with data.reportCount when the number isn't the one the admin saw. To act on them, take the course
     * down: that closes them too.
     */
    dismiss: contractBase.meta({ policy: "admin.courseReport.dismiss" }).input(adminCourseReportDismissInputSchema).output(adminCourseReportDismissResultSchema),
  },
  certificate: {
    /**
     * Fixes the name on any course's certificate, and the learner's profile name if it still holds the old one, and clears
     * the cached PDF. 403 REAUTH_REQUIRED; 404 CERTIFICATE_NOT_FOUND; 409 VERSION_CONFLICT with data.currentVersion.
     */
    fixName: contractBase.meta({ policy: "admin.certificate.fixName" }).input(certificateFixNameInputSchema).output(certificateFixNameResultSchema),
  },
  audit: {
    /** Read only: no procedure edits or deletes an audit row. */
    list: contractBase.meta({ policy: "admin.audit.list" }).input(adminAuditListInputSchema).output(adminAuditListViewSchema),
  },
  stats: {
    overview: contractBase.meta({ policy: "admin.stats.overview" }).output(adminStatsViewSchema),
  },
};
