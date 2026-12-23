import { adminContext } from "#server/orpc/admin-context";
import { os } from "#server/orpc/base";
import { getUserForAdmin, listUsersForAdmin, restoreAuthor, revokeAuthor, suspendUser, unsuspendUser } from "./admin-users.service";

// The admin's calls on accounts (M28, decision 0068). Each policy is the one of the same name in server/auth/policies.ts.

export const adminUserProcedures = {
  list: os.admin.user.list.handler(async ({ context, input }) => listUsersForAdmin({ db: context.db, input })),
  get: os.admin.user.get.handler(async ({ context, input }) => getUserForAdmin({ db: context.db, userId: input.userId })),
  suspend: os.admin.user.suspend.handler(async ({ context, input }) => suspendUser({ ...adminContext(context), input })),
  unsuspend: os.admin.user.unsuspend.handler(async ({ context, input }) => unsuspendUser({ ...adminContext(context), input })),
};

/** The rest of admin.author.* is the authors feature's grant. */
export const adminAuthorStatusProcedures = {
  revoke: os.admin.author.revoke.handler(async ({ context, input }) => revokeAuthor({ ...adminContext(context), input })),
  restore: os.admin.author.restore.handler(async ({ context, input }) => restoreAuthor({ ...adminContext(context), input })),
};
