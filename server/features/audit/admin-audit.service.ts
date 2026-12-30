import { SCRIPT_AUDIT_ACTIONS } from "#shared/audit";
import { ADMIN_AUDIT_PER_PAGE } from "#shared/contracts/admin";
import type { AdminAuditEvent, AdminAuditListInput, AdminAuditListView } from "#shared/contracts/admin";
import { listAccountEmails } from "#server/auth/account-rows";
import { getPublicNames } from "#server/features/authors";
import { getAdminCourses, getCategoryNames } from "#server/features/courses";
import type { Db } from "#server/utils/db";
import { cambodiaDayEnd, cambodiaDayStart } from "#server/utils/time";
import { countAuditEvents, listAuditEvents } from "./audit.repository";

// The admin reads the audit log (M28, decision 0078). Kept out of the feature's index: it asks features that write to the log.

interface ToActorOptions {
  row: { actorId: string | null; action: string };
  emails: ReadonlyMap<string, string>;
  names: ReadonlyMap<string, string>;
}

/** A null actor is `pnpm admin:grant`'s only for its own two actions: account deletion clears the actor of older rows too (0036). */
function toActor(options: ToActorOptions): AdminAuditEvent["actor"] {
  const { row, emails, names } = options;
  const { actorId, action } = row;
  if (actorId === null) return { kind: SCRIPT_AUDIT_ACTIONS.includes(action) ? "script" : "deleted" };
  const email = emails.get(actorId);
  return email === undefined ? { kind: "deleted" } : { kind: "account", userId: actorId, email, publicName: names.get(actorId) ?? null };
}

export async function listAuditForAdmin(options: { db: Db; input: AdminAuditListInput }): Promise<AdminAuditListView> {
  const { db, input } = options;
  const { page, from, to, ...exact } = input;
  const limit = ADMIN_AUDIT_PER_PAGE;
  const filters = {
    ...exact,
    since: from === undefined ? undefined : cambodiaDayStart(from),
    before: to === undefined ? undefined : cambodiaDayEnd(to),
  };
  const [rows, total] = await Promise.all([listAuditEvents({ db, filters, limit, offset: (page - 1) * limit }), countAuditEvents({ db, filters })]);

  const actorIds = [...new Set(rows.flatMap((row) => row.actorId ?? []))];
  const targetIds = (type: string) => [...new Set(rows.filter((row) => row.targetType === type).map((row) => row.targetId))];
  const userIds = [...new Set([...actorIds, ...targetIds("user")])];
  const [emails, names, courses, categories] = await Promise.all([
    listAccountEmails({ db, userIds }),
    getPublicNames({ db, userIds }),
    getAdminCourses({ db, ids: targetIds("course") }),
    getCategoryNames({ db, ids: targetIds("category").filter((id) => id !== "all") }),
  ]);
  const canOpen: Record<string, ReadonlyMap<string, unknown>> = { user: emails, course: courses };
  const targetNames = new Map<string, ReadonlyMap<string, string>>([
    ["user", names],
    ["category", categories],
    ["course", new Map([...courses].map(([id, course]) => [id, course.title]))],
  ]);
  return {
    events: rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      action: row.action,
      actor: toActor({ row, emails, names }),
      targetType: row.targetType,
      targetId: row.targetId,
      targetName: targetNames.get(row.targetType)?.get(row.targetId) ?? null,
      canOpenTarget: canOpen[row.targetType]?.has(row.targetId) ?? false,
    })),
    page,
    pageCount: Math.max(1, Math.ceil(total / limit)),
    total,
  };
}
