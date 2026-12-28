import { adminContext } from "#server/orpc/admin-context";
import { os } from "#server/orpc/base";
import { deliverOutboxAfterCommit } from "#server/orpc/outbox";
import { downloadCertificate, fixCertificateName, listMyCertificates, verifyCertificate } from "./certificates.service";

// Certificates (plan M11). Each procedure's policy is the one of the same name in server/auth/policies.ts, applied before
// input is validated. The caller comes from the session, never the input: the PDF is found by (id, session user id).

export const certificateProcedures = {
  verify: os.certificate.verify.handler(async ({ context, input }) => verifyCertificate({ db: context.db, id: input.certificateId })),
  listMine: os.certificate.listMine.handler(async ({ context }) => listMyCertificates({ db: context.db, actor: context.actor })),
  download: os.certificate.download.handler(async ({ context, input }) =>
    downloadCertificate({
      db: context.db,
      actor: context.actor,
      files: context.files,
      loadFonts: context.loadCertificateFonts,
      siteOrigin: context.siteOrigin,
      id: input.certificateId,
    })),
};

/** admin.certificate.* (M28, decision 0078): only the admin fixes a name. */
export const adminCertificateProcedures = {
  fixName: os.admin.certificate.fixName.handler(async ({ context, input }) =>
    fixCertificateName({ ...adminContext(context), afterCommit: (ids) => deliverOutboxAfterCommit({ context, ids }), input })),
};
