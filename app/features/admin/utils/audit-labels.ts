import type { AuditAction, AuditTargetType, RETIRED_AUDIT_ACTIONS } from "#shared/audit";

// The audit log in plain words (M28, decision 0078). Typed by shared/audit.ts, so a new action is a type error here.

export const AUDIT_ACTION_LABELS: Record<AuditAction | (typeof RETIRED_AUDIT_ACTIONS)[number], string> = {
  "account.delete": "Deleted their account",
  "admin.application.approve": "Approved an author request",
  "admin.application.reject": "Rejected an author request",
  "admin.author.grant": "Made someone an author",
  "admin.author.restore": "Restored author access",
  "admin.author.revoke": "Revoked author access",
  "admin.certificate.fixName": "Fixed a certificate name",
  "admin.course.restore": "Restored a course",
  "admin.course.takeDown": "Took a course down",
  "admin.courseReport.dismiss": "Dismissed course reports",
  "admin.grant": "Made someone an admin",
  "admin.revoke": "Removed an admin",
  "admin.user.suspend": "Suspended an account",
  "admin.user.unsuspend": "Lifted a suspension",
  "apiKey.create": "Created an API key",
  "apiKey.revoke": "Revoked an API key",
  "author.application.submit": "Asked to become an author",
  "author.profile.update": "Updated an author profile",
  "author.publicName.change": "Changed a public name",
  "category.create": "Created a category",
  "category.delete": "Deleted a category",
  "category.reorder": "Reordered categories",
  "category.update": "Changed a category",
  "certificate.fixName": "Fixed a certificate name (by the course's author)",
  "course.archive": "Archived a course",
  "course.cover.remove": "Removed a course cover",
  "course.cover.upload": "Uploaded a course cover",
  "course.create": "Created a course",
  "course.delete": "Deleted a course",
  "course.import": "Imported a course",
  "course.publish": "Published a course",
  "course.replace": "Replaced a course from a file",
  "course.restore": "Took a course out of the archive",
  "course.unpublish": "Unpublished a course",
  "course.update": "Changed a course",
  "courseUpdate.discard": "Discarded a course update",
  "courseUpdate.publish": "Published a course update",
  "courseUpdate.start": "Started a course update",
  "lesson.create": "Added a lesson",
  "lesson.image.upload": "Uploaded a lesson picture",
  "lesson.move": "Moved a lesson",
  "lesson.pdf.remove": "Removed a lesson PDF",
  "lesson.pdf.upload": "Uploaded a lesson PDF",
  "lesson.remove": "Removed a lesson",
  "lesson.reorder": "Reordered lessons",
  "lesson.update": "Changed a lesson",
  "outline.arrange": "Rearranged a course outline",
  "question.create": "Added a question",
  "question.remove": "Removed a question",
  "question.reorder": "Reordered questions",
  "question.update": "Changed a question",
  "report.dismiss": "Dismissed nickname reports",
  "report.reset": "Reset a nickname",
  "section.create": "Added a section",
  "section.remove": "Removed a section",
  "section.reorder": "Reordered sections",
  "section.update": "Changed a section",
};

const SERIOUS: ReadonlySet<string> = new Set<AuditAction>([
  "account.delete",
  "admin.author.revoke",
  "admin.course.takeDown",
  "admin.revoke",
  "admin.user.suspend",
  "category.delete",
  "course.delete",
]);

/** Someone lost access or something is gone: the only rows in colour. */
export function isSeriousAction(action: string) {
  return SERIOUS.has(action);
}

/** Where an action sits in the filter's list. The first match wins, so `admin.course.` comes under Courses. */
const GROUPS: readonly { label: string; starts: RegExp }[] = [
  { label: "Courses", starts: /^(admin\.course\.|course\.|courseUpdate\.|outline\.|section\.)/ },
  { label: "Lessons and questions", starts: /^(lesson|question)\./ },
  { label: "Categories", starts: /^category\./ },
  { label: "Accounts and authors", starts: /^(account|apiKey|author|admin\.(application|author|user|grant|revoke))(\.|$)/ },
  { label: "Reports and certificates", starts: /./ },
];

/** The filter's actions under headings, each list by its label. */
export function auditActionGroups<T extends string>(actions: readonly T[]) {
  const groups = GROUPS.map(({ label }) => ({ label, items: [] as { label: string; value: T }[] }));
  for (const value of actions) {
    groups[GROUPS.findIndex(({ starts }) => starts.test(value))]!.items.push({ label: auditActionLabel(value), value });
  }
  for (const { items } of groups) items.sort((a, b) => a.label.localeCompare(b.label));
  return groups;
}

export const AUDIT_TARGET_LABELS: Record<AuditTargetType, string> = {
  account: "Account deletion",
  api_key: "API key",
  author_application: "Author request",
  category: "Category",
  certificate: "Certificate",
  course: "Course",
  lesson: "Lesson",
  nickname_report: "Nickname report",
  question: "Question",
  section: "Section",
  user: "Account",
};

/** The server sends strings: an action it knows and this page doesn't yet shows as it is. */
export function auditActionLabel(action: string) {
  return Object.hasOwn(AUDIT_ACTION_LABELS, action) ? AUDIT_ACTION_LABELS[action as keyof typeof AUDIT_ACTION_LABELS] : action;
}
