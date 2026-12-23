import { os } from "#server/orpc/base";
import { listAuditForAdmin } from "./admin-audit.service";

// Reading the audit log (M28, decision 0078). There is no procedure that changes it.

export const adminAuditProcedures = {
  list: os.admin.audit.list.handler(async ({ context, input }) => listAuditForAdmin({ db: context.db, input })),
};
