import * as v from "valibot";
import { expectedVersionSchema, idSchema } from "#shared/courses";
import { userCodeSchema } from "#shared/device-grants";
import { contractBase } from "./base";

// The Allow page (M26, decision 0066): an author looks at a code their AI showed them, then allows or denies it. Every
// call takes the code as typed (small letters, spaces and dashes are fine) and answers 404 DEVICE_CODE_NOT_FOUND for one
// that is unknown, expired or already decided. Neither the device code nor the upload token ever appears here.

export const deviceGrantCodeInputSchema = v.strictObject({ userCode: userCodeSchema });

/** What the AI may save: a new draft, or one of the author's own courses at the version they saw (course.get). */
export const deviceGrantTargetSchema = v.union([
  v.literal("new"),
  v.strictObject({ courseId: idSchema, expectedVersion: expectedVersionSchema }),
]);

export const deviceGrantApproveInputSchema = v.strictObject({ userCode: userCodeSchema, target: deviceGrantTargetSchema });

export const deviceGrantViewSchema = v.object({
  /** As the AI shows it: KQTM-RTXP. */
  userCode: v.string(),
  /** UTC milliseconds. */
  createdAt: v.number(),
  expiresAt: v.number(),
});

export type DeviceGrantCodeInput = v.InferOutput<typeof deviceGrantCodeInputSchema>;
export type DeviceGrantApproveInput = v.InferOutput<typeof deviceGrantApproveInputSchema>;
export type DeviceGrantView = v.InferOutput<typeof deviceGrantViewSchema>;

const okSchema = v.object({ ok: v.literal(true) });

export const deviceGrantContract = {
  /** The waiting code, for the author to compare. */
  lookup: contractBase.meta({ policy: "deviceGrant.lookup" }).input(deviceGrantCodeInputSchema).output(deviceGrantViewSchema),
  /**
   * Allows one save. `expectedVersion` is `course.get`'s `version` (the open update's, else the course's). 404
   * COURSE_NOT_FOUND for a missing course or another author's; 409 VERSION_CONFLICT when it changed since.
   */
  approve: contractBase.meta({ policy: "deviceGrant.approve" }).input(deviceGrantApproveInputSchema).output(okSchema),
  /** Refuses the code; the AI's next poll answers access_denied. */
  deny: contractBase.meta({ policy: "deviceGrant.deny" }).input(deviceGrantCodeInputSchema).output(okSchema),
};
