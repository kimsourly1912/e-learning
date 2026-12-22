import * as v from "valibot";
import { emailSchema } from "#shared/auth";
import { decisionReasonSchema, publicNameSchema } from "#shared/authors";
import { idSchema } from "#shared/courses";
import { APPLICATION_STATUSES } from "./author";
import { contractBase } from "./base";

// The platform admin's calls (M27, decision 0067). Being admin gives no way into another author's course. No call here,
// or anywhere, can make an admin: only `pnpm admin:grant` does.

export const ADMIN_APPLICATIONS_PER_PAGE = 25;

const versionSchema = v.pipe(v.number(), v.integer(), v.minValue(1));

export const adminApplicationListInputSchema = v.strictObject({
  /** From 1. A page past the end is empty. */
  page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)), 1),
});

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
     * USER_NOT_VERIFIED; 409 ALREADY_AUTHOR; 409 AUTHOR_REVOKED (restoring one comes with M28); 400
     * PUBLIC_NAME_NOT_ALLOWED.
     */
    grant: contractBase.meta({ policy: "admin.author.grant" }).input(adminGrantAuthorInputSchema).output(adminGrantAuthorResultSchema),
  },
};
