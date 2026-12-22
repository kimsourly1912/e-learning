import { requireUserId } from "#server/auth/actor";
import { os } from "#server/orpc/base";
import type { RpcContext } from "#server/orpc/context";
import { deliverOutboxAfterCommit } from "#server/orpc/outbox";
import { approveApplication, getApplicationForAdmin, grantAuthor, listApplicationsForAdmin, rejectApplication } from "./admin-applications.service";
import type { AdminContext } from "./admin-applications.service";
import { getMyApplication, submitApplication, withdrawApplication } from "./applications.service";
import type { ApplicantContext } from "./applications.service";
import { getMyAuthorProfile, updateMyAuthorProfile } from "./authors.service";

// Authors and their applications (M27, decision 0067). Each procedure's policy is the one of the same name in
// server/auth/policies.ts, applied before input is validated. The user comes from the session, never the input.

function applicantContext(context: RpcContext): ApplicantContext {
  return { db: context.db, actor: context.actor, applicationsOpen: context.authorApplicationsOpen, now: Date.now() };
}

function afterCommit(context: RpcContext) {
  return (ids: string[]) => deliverOutboxAfterCommit({ context, ids });
}

function adminContext(context: RpcContext): AdminContext {
  return {
    db: context.db,
    actorId: requireUserId(context.actor),
    requestId: context.requestId,
    siteOrigin: context.siteOrigin,
    afterCommit: afterCommit(context),
    now: Date.now(),
  };
}

export const authorApplicationProcedures = {
  submit: os.authorApplication.submit.handler(async ({ context, input }) =>
    submitApplication({
      ...applicantContext(context),
      input,
      requestId: context.requestId,
      siteOrigin: context.siteOrigin,
      verifyTurnstile: context.verifyTurnstile,
      afterCommit: afterCommit(context),
    })),
  mine: os.authorApplication.mine.handler(async ({ context }) => getMyApplication(applicantContext(context))),
  withdraw: os.authorApplication.withdraw.handler(async ({ context, input }) => withdrawApplication({ ...applicantContext(context), input })),
};

export const authorProfileProcedures = {
  get: os.authorProfile.get.handler(async ({ context }) => getMyAuthorProfile({ db: context.db, actor: context.actor })),
  update: os.authorProfile.update.handler(async ({ context, input }) =>
    updateMyAuthorProfile({ db: context.db, actor: context.actor, input, requestId: context.requestId, now: Date.now() })),
};

export const adminProcedures = {
  application: {
    list: os.admin.application.list.handler(async ({ context, input }) => listApplicationsForAdmin({ db: context.db, page: input.page })),
    get: os.admin.application.get.handler(async ({ context, input }) => getApplicationForAdmin({ db: context.db, id: input.id })),
    approve: os.admin.application.approve.handler(async ({ context, input }) => approveApplication({ ...adminContext(context), input })),
    reject: os.admin.application.reject.handler(async ({ context, input }) => rejectApplication({ ...adminContext(context), input })),
  },
  author: {
    grant: os.admin.author.grant.handler(async ({ context, input }) => grantAuthor({ ...adminContext(context), input })),
  },
};
