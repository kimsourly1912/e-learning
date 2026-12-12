import * as v from "valibot";
import { AVATAR_IDS, avatarIdSchema, certificateNameSchema, nicknameSchema } from "#shared/profiles";
import { contractBase } from "./base";

// The signed-in learner's own profile. The user id always comes from the session, never from input.

export const profileViewSchema = v.object({
  nickname: v.string(),
  avatarId: v.picklist(AVATAR_IDS),
  hideFromLeaderboard: v.boolean(),
  version: v.number(),
  /** When the nickname was last changed (UTC ms), or null while it is the starting one. */
  nicknameChangedAt: v.nullable(v.number()),
  /** The earliest time the nickname may change again (UTC ms), or null if it may change now. */
  nextNicknameChangeAt: v.nullable(v.number()),
  /** The full name for certificates, or null until the learner types it (M10). Issued certificates keep their copy. */
  certificateName: v.nullable(v.string()),
});

// strictObject: an unknown key (for example isAuthor) is a validation error, not silently dropped.
export const profileUpdateInputSchema = v.strictObject({
  expectedVersion: v.pipe(v.number(), v.integer(), v.minValue(1)),
  nickname: v.optional(nicknameSchema),
  avatarId: v.optional(avatarIdSchema),
  hideFromLeaderboard: v.optional(v.boolean()),
  /** Latin letters only for v1 (owner's decision, Dec 12, 2026). Saved normalized; it can't be cleared. */
  certificateName: v.optional(certificateNameSchema),
});

export type ProfileView = v.InferOutput<typeof profileViewSchema>;
export type ProfileUpdateInput = v.InferOutput<typeof profileUpdateInputSchema>;

export const profileContract = {
  get: contractBase.meta({ policy: "profile.get" }).output(profileViewSchema),
  update: contractBase.meta({ policy: "profile.update" }).input(profileUpdateInputSchema).output(profileViewSchema),
};
