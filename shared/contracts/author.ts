import * as v from "valibot";
import { bioSchema, publicNameSchema, sampleUrlSchema, teachesSchema } from "#shared/authors";
import { idSchema } from "#shared/courses";
import { contractBase } from "./base";

// Becoming an author, and what an author shows in public (M27, decision 0067). The user always comes from the session.

export const APPLICATION_STATUSES = ["pending", "approved", "rejected", "withdrawn"] as const;

const versionSchema = v.pipe(v.number(), v.integer(), v.minValue(1));

export const applicationSubmitInputSchema = v.strictObject({
  publicName: publicNameSchema,
  teaches: teachesSchema,
  /** Leave it out when there is none. */
  sampleUrl: v.optional(sampleUrlSchema),
  /** The Turnstile widget's token, used once. */
  turnstileToken: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
});

export const myApplicationSchema = v.object({
  id: v.string(),
  status: v.picklist(APPLICATION_STATUSES),
  publicName: v.string(),
  teaches: v.string(),
  sampleUrl: v.nullable(v.string()),
  createdAt: v.number(),
  /** When the admin decided; null while it waits, and after a withdrawal. */
  decidedAt: v.nullable(v.number()),
  /** Why it was rejected. Text the admin typed: show it as text. */
  decisionReason: v.nullable(v.string()),
  version: v.number(),
});

export const myApplicationViewSchema = v.object({
  /** False while applications are switched off: show no form. */
  applicationsOpen: v.boolean(),
  /** The caller may send a request right now (open, verified email, never an author, none waiting, no 30-day wait). */
  canApply: v.boolean(),
  /** The end of the 30-day wait after a rejection (UTC ms), or null when there is no wait now. */
  reapplyAt: v.nullable(v.number()),
  /** The caller's newest request, or null. */
  application: v.nullable(myApplicationSchema),
  /**
   * Set while the admin has revoked the caller as an author, with the admin's reason (text: show it as text). The reason
   * is null only for a row changed outside the app.
   */
  revoked: v.nullable(v.object({ reason: v.nullable(v.string()) })),
});

export const applicationWithdrawInputSchema = v.strictObject({ id: idSchema, expectedVersion: versionSchema });

export const authorProfileViewSchema = v.object({
  publicName: v.string(),
  bio: v.string(),
  version: v.number(),
  /** When the name may change again (UTC ms), or null when it may now. The bio can always change. */
  nextPublicNameChangeAt: v.nullable(v.number()),
});

export const authorProfileUpdateInputSchema = v.strictObject({
  expectedVersion: versionSchema,
  publicName: publicNameSchema,
  bio: bioSchema,
});

export type ApplicationSubmitInput = v.InferOutput<typeof applicationSubmitInputSchema>;
export type ApplicationWithdrawInput = v.InferOutput<typeof applicationWithdrawInputSchema>;
export type MyApplication = v.InferOutput<typeof myApplicationSchema>;
export type MyApplicationView = v.InferOutput<typeof myApplicationViewSchema>;
export type AuthorProfileView = v.InferOutput<typeof authorProfileViewSchema>;
export type AuthorProfileUpdateInput = v.InferOutput<typeof authorProfileUpdateInputSchema>;

export const authorApplicationContract = {
  /**
   * Sends a request. 403 APPLICATIONS_CLOSED while switched off; 409 APPLICATION_PENDING; 409 APPLICATION_WAIT with
   * data.reapplyAt in the 30 days after a rejection; 400 PUBLIC_NAME_NOT_ALLOWED or PUBLIC_NAME_RESERVED; 409
   * PUBLIC_NAME_TAKEN; 400 TURNSTILE_FAILED (ask for a new
   * token); 503 UNAVAILABLE when the check can't be made; 409 ALREADY_AUTHOR when the admin made the caller an author
   * meanwhile; 429 after 5 a minute from one address.
   */
  submit: contractBase.meta({ policy: "authorApplication.submit" }).input(applicationSubmitInputSchema).output(myApplicationViewSchema),
  mine: contractBase.meta({ policy: "authorApplication.mine" }).output(myApplicationViewSchema),
  /** Own waiting request only. 404 APPLICATION_NOT_FOUND; 409 APPLICATION_DECIDED; 409 VERSION_CONFLICT. */
  withdraw: contractBase.meta({ policy: "authorApplication.withdraw" }).input(applicationWithdrawInputSchema).output(myApplicationViewSchema),
};

export const authorProfileContract = {
  get: contractBase.meta({ policy: "authorProfile.get" }).output(authorProfileViewSchema),
  /**
   * 409 VERSION_CONFLICT with data.currentVersion. For a new name only: 400 PUBLIC_NAME_NOT_ALLOWED or PUBLIC_NAME_RESERVED;
   * 409 PUBLIC_NAME_TAKEN; 409 PUBLIC_NAME_CHANGE_TOO_SOON with data.nextPublicNameChangeAt, 30 days after the last change.
   */
  update: contractBase.meta({ policy: "authorProfile.update" }).input(authorProfileUpdateInputSchema).output(authorProfileViewSchema),
};
