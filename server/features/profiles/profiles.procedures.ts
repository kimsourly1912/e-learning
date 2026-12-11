import { requireUserId } from "#server/auth/actor";
import { os } from "#server/orpc/base";
import { getMyProfile, updateMyProfile } from "./profiles.service";

// Policies: "profile.get" and "profile.update" (signed in), named in shared/contracts/profile.ts.
// The user id comes from the session actor, never from input.
export const profileProcedures = {
  get: os.profile.get.handler(async ({ context }) =>
    getMyProfile({ db: context.db, userId: requireUserId(context.actor), now: Date.now() })),
  update: os.profile.update.handler(async ({ context, input }) =>
    updateMyProfile({ db: context.db, userId: requireUserId(context.actor), input, now: Date.now() })),
};
