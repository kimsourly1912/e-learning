import * as v from "valibot";
import { certificateNameSchema } from "#shared/profiles";
import { contractBase } from "./base";

// Certificates (plan M11). The verify page is public; the PDF is for the certificate's owner; the typo fix is the
// author's. The owner of a certificate always comes from the session, never from input.

/**
 * A certificate id from a URL. Any short text is accepted on purpose: a mistyped or made-up id must give the same
 * 404 CERTIFICATE_NOT_FOUND as an unknown one, so the page needs one "Certificate not found" case, not two.
 */
export const certificateIdSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(64));

export const certificateIdInputSchema = v.strictObject({ certificateId: certificateIdSchema });

/**
 * What anyone with the link sees (spec "Certificates"): the course, the name, the date and the status. Nothing else,
 * not the learner's id, email, nickname or the exam try.
 */
export const certificateVerifyViewSchema = v.object({
  /** A certificate never changes after it is issued and v1 has no revoking, so every row found is valid. */
  status: v.picklist(["valid"]),
  fullName: v.string(),
  /** The course title as it was when the certificate was issued. */
  courseTitle: v.string(),
  issuedAt: v.number(),
  /** The course page for "Earn your own certificate": null unless the course is published (owner's decision, Dec 12). */
  courseSlug: v.nullable(v.string()),
});

/** One certificate on My learning, newest first. */
export const myCertificateSchema = v.object({
  id: v.string(),
  fullName: v.string(),
  courseTitle: v.string(),
  issuedAt: v.number(),
});

export const myCertificatesViewSchema = v.object({ certificates: v.array(myCertificateSchema) });

export const certificateFixNameInputSchema = v.strictObject({
  certificateId: certificateIdSchema,
  expectedVersion: v.pipe(v.number(), v.integer(), v.minValue(1)),
  /** Latin letters only for v1, saved normalized (the same schema as the learner's own field). */
  fullName: certificateNameSchema,
});

/** The author's view of a fixed certificate: the new version goes into the next fix. */
export const certificateFixNameResultSchema = v.object({
  id: v.string(),
  fullName: v.string(),
  nameCorrectedAt: v.nullable(v.number()),
  version: v.number(),
});

export type CertificateVerifyView = v.InferOutput<typeof certificateVerifyViewSchema>;
export type MyCertificate = v.InferOutput<typeof myCertificateSchema>;
export type CertificateFixNameInput = v.InferOutput<typeof certificateFixNameInputSchema>;
export type CertificateFixNameResult = v.InferOutput<typeof certificateFixNameResultSchema>;

export const certificateContract = {
  /**
   * Anyone, as GET so the server-rendered /verify/:id page can call it (decision 0023). 404 CERTIFICATE_NOT_FOUND for
   * an unknown id, a mistyped one, or a deleted account's certificate.
   */
  verify: contractBase
    .meta({ policy: "certificate.verify" })
    .route({ method: "GET" })
    .input(certificateIdInputSchema)
    .output(certificateVerifyViewSchema),
  /** Signed in: the caller's own certificates for My learning. */
  listMine: contractBase.meta({ policy: "certificate.listMine" }).output(myCertificatesViewSchema),
  /**
   * Signed in: the caller's own certificate as a PDF, built once and kept in R2. 404 CERTIFICATE_NOT_FOUND for an id
   * that is unknown or belongs to someone else (the same answer, so ids can't be probed).
   */
  download: contractBase.meta({ policy: "certificate.download" }).input(certificateIdInputSchema).output(v.file()),
  /**
   * Author: fixes the name on one certificate (and the learner's profile name if it still holds the old one), clears
   * its cached PDF and writes an audit event. 404 CERTIFICATE_NOT_FOUND; 409 VERSION_CONFLICT with data.currentVersion.
   */
  fixName: contractBase.meta({ policy: "certificate.fixName" }).input(certificateFixNameInputSchema).output(certificateFixNameResultSchema),
};
