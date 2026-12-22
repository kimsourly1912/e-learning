import * as v from "valibot";
import { contractBase } from "./base";

// Account deletion (plan M13; spec "Deleting an account"). No input: the account is always the caller's own.

export const accountDeleteResultSchema = v.object({ deleted: v.literal(true) });

export type AccountDeleteResult = v.InferOutput<typeof accountDeleteResultSchema>;

export const accountContract = {
  /**
   * Signed in. Deletes the caller's account and all their learning data, certificates included; their verify links
   * then show not found and every session ends. An author's drafts are deleted too. 403
   * ADMIN_ACCOUNT for an admin, 403 AUTHOR_HAS_COURSES while the caller owns a course that has left draft, 403
   * REAUTH_REQUIRED when the session signed in more than 24 hours ago (sign in again, then retry), 409 INVALID_STATE when
   * a draft changed during the delete (retry).
   */
  delete: contractBase.meta({ policy: "account.delete" }).output(accountDeleteResultSchema),
};
