import * as v from "valibot";
import { emailSchema } from "#shared/auth";
import { decisionReasonSchema, publicNameSchema } from "#shared/authors";
import { idSchema } from "#shared/courses";
import { APPLICATION_STATUSES } from "./author";
import { contractBase } from "./base";

// The platform admin's calls (M27, decision 0067). Being admin gives no way into another author's course. No call here,
// or anywhere, can make an admin: only `pnpm admin:grant` does. The user and course calls came with M28 (decision 0068).

export const ADMIN_APPLICATIONS_PER_PAGE = 25;
export const ADMIN_USERS_PER_PAGE = 25;
export const ADMIN_COURSES_PER_PAGE = 25;
export const ADMIN_SEARCH_MAX = 100;

const versionSchema = v.pipe(v.number(), v.integer(), v.minValue(1));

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

export const adminApproveInputSchema = v.strictObject({ id: idSchema, expectedVersion: versionSchema });
export const adminRejectInputSchema = v.strictObject({ ...adminApproveInputSchema.entries, reason: decisionReasonSchema });

export const adminGrantAuthorInputSchema = v.strictObject({
  email: emailSchema,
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

/** The person reads the reason in an email. */
export const adminUserActionInputSchema = v.strictObject({ userId: userIdSchema, reason: decisionReasonSchema });

export const adminCourseListInputSchema = v.strictObject({
  page: pageSchema,
  /** In the title. */
  search: searchSchema,
  status: v.optional(v.picklist(["published", "unpublished"])),
  takenDown: v.optional(v.boolean()),
  ownerId: v.optional(userIdSchema),
});

export const adminCourseItemSchema = v.object({
  id: v.string(),
  title: v.string(),
  ownerId: v.string(),
  /** The owner's public name. */
  ownerName: v.nullable(v.string()),
  status: v.picklist(["published", "unpublished"]),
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
});

/** The owner reads the reason in an email, and in the author area while the course is down. */
export const adminCourseActionInputSchema = v.strictObject({ id: idSchema, expectedVersion: versionSchema, reason: decisionReasonSchema });

export type AdminUserListInput = v.InferOutput<typeof adminUserListInputSchema>;
export type AdminUserItem = v.InferOutput<typeof adminUserItemSchema>;
export type AdminUserListView = v.InferOutput<typeof adminUserListViewSchema>;
export type AdminUserView = v.InferOutput<typeof adminUserViewSchema>;
export type AdminUserActionInput = v.InferOutput<typeof adminUserActionInputSchema>;
export type AdminCourseListInput = v.InferOutput<typeof adminCourseListInputSchema>;
export type AdminCourseItem = v.InferOutput<typeof adminCourseItemSchema>;
export type AdminCourseListView = v.InferOutput<typeof adminCourseListViewSchema>;
export type AdminCourseActionInput = v.InferOutput<typeof adminCourseActionInputSchema>;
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
     * data.currentVersion; 409 ALREADY_AUTHOR when the account already became one.
     */
    approve: contractBase.meta({ policy: "admin.application.approve" }).input(adminApproveInputSchema).output(adminApplicationViewSchema),
    /** The applicant reads the reason. The same errors as approve, without ALREADY_AUTHOR. */
    reject: contractBase.meta({ policy: "admin.application.reject" }).input(adminRejectInputSchema).output(adminApplicationViewSchema),
  },
  author: {
    /**
     * Makes an account an author by its email, and approves its waiting request if there is one. 404 USER_NOT_FOUND; 409
     * USER_NOT_VERIFIED; 409 ALREADY_AUTHOR; 409 AUTHOR_REVOKED (restore them instead); 400
     * PUBLIC_NAME_NOT_ALLOWED.
     */
    grant: contractBase.meta({ policy: "admin.author.grant" }).input(adminGrantAuthorInputSchema).output(adminGrantAuthorResultSchema),
    /**
     * Takes the author area, keys and device uploads away; their courses leave the catalog and learners in one finish it.
     * Errors as user.suspend; 409 INVALID_STATE unless they are an active author.
     */
    revoke: contractBase.meta({ policy: "admin.author.revoke" }).input(adminUserActionInputSchema).output(adminUserViewSchema),
    /** Errors as user.suspend; 409 INVALID_STATE unless they are a revoked author. */
    restore: contractBase.meta({ policy: "admin.author.restore" }).input(adminUserActionInputSchema).output(adminUserViewSchema),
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
    unsuspend: contractBase.meta({ policy: "admin.user.unsuspend" }).input(adminUserActionInputSchema).output(adminUserViewSchema),
  },
  course: {
    list: contractBase.meta({ policy: "admin.course.list" }).input(adminCourseListInputSchema).output(adminCourseListViewSchema),
    /**
     * Closes the course to everyone but its author. 403 REAUTH_REQUIRED; 404 COURSE_NOT_FOUND (a draft too); 409
     * INVALID_STATE when already down; 409 VERSION_CONFLICT with data.currentVersion.
     */
    takeDown: contractBase.meta({ policy: "admin.course.takeDown" }).input(adminCourseActionInputSchema).output(adminCourseItemSchema),
    /** The same errors; 409 INVALID_STATE when not taken down. */
    restore: contractBase.meta({ policy: "admin.course.restore" }).input(adminCourseActionInputSchema).output(adminCourseItemSchema),
  },
};
