// Every action and target type the server writes to the audit log (M28, decision 0078). auditEventStatement takes only
// these, so the admin's filter menu can't miss one: a new action is a type error until it is listed here.

export const AUDIT_ACTIONS = [
  "account.delete",
  "admin.application.approve",
  "admin.application.reject",
  "admin.author.grant",
  "admin.author.restore",
  "admin.author.revoke",
  "admin.certificate.fixName",
  "admin.course.restore",
  "admin.course.takeDown",
  "admin.courseReport.dismiss",
  "admin.grant",
  "admin.revoke",
  "admin.user.suspend",
  "admin.user.unsuspend",
  "apiKey.create",
  "apiKey.revoke",
  "author.application.submit",
  "author.profile.update",
  "author.publicName.change",
  "category.create",
  "category.delete",
  "category.reorder",
  "category.update",
  "course.archive",
  "course.cover.remove",
  "course.cover.upload",
  "course.create",
  "course.delete",
  "course.import",
  "course.publish",
  "course.replace",
  "course.restore",
  "course.unpublish",
  "course.update",
  "courseUpdate.discard",
  "courseUpdate.publish",
  "courseUpdate.start",
  "lesson.create",
  "lesson.image.upload",
  "lesson.move",
  "lesson.pdf.remove",
  "lesson.pdf.upload",
  "lesson.remove",
  "lesson.reorder",
  "lesson.update",
  "outline.arrange",
  "question.create",
  "question.remove",
  "question.reorder",
  "question.update",
  "report.dismiss",
  "report.reset",
  "section.create",
  "section.remove",
  "section.reorder",
  "section.update",
] as const;

/** Written before M28 PR 2 only: older rows still hold it, so it can be filtered by. */
export const RETIRED_AUDIT_ACTIONS = ["certificate.fixName"] as const;

/** What `pnpm admin:grant` writes (scripts/admin-grant-sql.ts): the only rows that never had an actor. */
export const SCRIPT_AUDIT_ACTIONS: readonly string[] = ["admin.grant", "admin.revoke"] satisfies AuditAction[];

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_TARGET_TYPES = [
  "account",
  "api_key",
  "author_application",
  "category",
  "certificate",
  "course",
  "lesson",
  "nickname_report",
  "question",
  "section",
  "user",
] as const;

export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];
