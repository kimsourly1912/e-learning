import { os } from "#server/orpc/base";
import { claimCertificate } from "./certificate-claim.service";

// certificate.claim (M21). It sits in the certificate contract but is served here, beside the exam, because both
// finish a course the same way (certificate-claim.service.ts); the router puts it under `certificate`. Its policy is
// the one of the same name in server/auth/policies.ts. The actor and the time come from the server.

export const certificateClaimProcedure = os.certificate.claim.handler(async ({ context, input }) =>
  claimCertificate({ db: context.db, actor: context.actor, input, now: Date.now() }));
