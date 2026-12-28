// Dev server data: an admin (scripts/dev-seed.ts grants the flag), an author, a second author, an applicant with a
// waiting request, a learner, a suspended learner, a revoked author with a published course, the mock courses (the first
// author's), a course that was taken down, an open course report and the audit rows of what was done. Run by `pnpm dev:seed` (server/dev/seed-task.ts,
// registered for `nuxt dev` only, so none of this is in a deployed Worker). Safe to run again: the accounts go back
// to their known state and courses that exist are left alone.
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { auditEvents } from "#server/db/schema/audit";
import { account, session, user } from "#server/db/schema/auth";
import { authorApplications, authorProfiles } from "#server/db/schema/authors";
import { courses } from "#server/db/schema/courses";
import { courseReports } from "#server/db/schema/reports";
import { publicNameKey } from "#server/features/authors/authors.rules";
import { createCategory, listCategories } from "#server/features/courses/categories.service";
import { createCourse, getCourseView, listCourses, publishCourse, updateCourse } from "#server/features/courses/courses.service";
import type { AuthorContext } from "#server/features/courses/courses.types";
import { createLesson, updateLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { createSection } from "#server/features/courses/sections.service";
import { documentJsonToMarkdown } from "#server/features/courses/tiptap-markdown.rules";
import { getMyProfile, updateMyProfile } from "#server/features/profiles";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { courseHref } from "#shared/utils/lesson-pages";
import { MOCK_COURSES } from "./mock-courses";
import type { MockCourse } from "./mock-courses";

/** For the local database only. */
export const DEV_PASSWORD = "test123456";

interface DevAccount {
  role: string;
  email: string;
  name: string;
  /** Revoked ones are active while the seed makes their course. */
  authorStatus: "none" | "active" | "revoked";
  /** Has a waiting author request. */
  applies?: boolean;
  suspended?: boolean;
}

/** scripts/dev-seed.ts makes this account the admin. Its password works on the dev server only (decision 0087). */
export const DEV_ADMIN_EMAIL = "admin@gmail.com";
const AUTHOR_EMAIL = "author@gmail.com";
const SECOND_AUTHOR_EMAIL = "author2@gmail.com";
const REVOKED_AUTHOR_EMAIL = "revoked@gmail.com";
const LEARNER_EMAIL = "learner@gmail.com";
const SUSPENDED_EMAIL = "suspended@gmail.com";

export const DEV_ACCOUNTS: readonly DevAccount[] = [
  { role: "admin", email: DEV_ADMIN_EMAIL, name: "Dev Admin", authorStatus: "none" },
  { role: "author", email: AUTHOR_EMAIL, name: "Dev Author", authorStatus: "active" },
  { role: "second author, one course taken down", email: SECOND_AUTHOR_EMAIL, name: "Second Author", authorStatus: "active" },
  { role: "applicant", email: "applicant@gmail.com", name: "Dev Applicant", authorStatus: "none", applies: true },
  { role: "learner", email: LEARNER_EMAIL, name: "Dev Learner", authorStatus: "none" },
  { role: "suspended learner, can't sign in", email: SUSPENDED_EMAIL, name: "Dev Suspended", authorStatus: "none", suspended: true },
  { role: "revoked author of a published course", email: REVOKED_AUTHOR_EMAIL, name: "Revoked Author", authorStatus: "revoked" },
];

/** What the pages of a suspension, a revoke and a takedown show. */
const DEV_REASON = "Copied lessons from another site.";

interface ResetAccountOptions {
  db: Db;
  spec: DevAccount;
  now: number;
}

/**
 * Makes the account or puts it back: verified email, the dev password, its role, its author profile or waiting request,
 * signed out. Never admin here: only `pnpm admin:grant` sets that, which scripts/dev-seed.ts runs next. A revoked author is left active here (seedDevData).
 */
async function resetAccount(options: ResetAccountOptions) {
  const { db, spec, now } = options;
  const { email, name, authorStatus, applies = false, suspended = false } = spec;
  const at = new Date(now);
  const flags = {
    isAdmin: false,
    authorStatus: authorStatus === "none" ? ("none" as const) : ("active" as const),
    authorRevokedReason: null,
    suspendedAt: suspended ? at : null,
    suspendedReason: suspended ? DEV_REASON : null,
    suspendedBy: suspended ? "dev-seed" : null,
  };
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  const userId = existing?.id ?? newId();
  const password = await hashPassword(DEV_PASSWORD);

  await db.batch([
    db.insert(user)
      .values({ id: userId, name, email, emailVerified: true, ...flags, createdAt: at, updatedAt: at })
      .onConflictDoUpdate({ target: user.id, set: { emailVerified: true, ...flags, updatedAt: at } }),
    db.delete(account).where(and(eq(account.userId, userId), eq(account.providerId, "credential"))),
    db.insert(account)
      .values({ id: newId(), accountId: userId, providerId: "credential", userId, password, createdAt: at, updatedAt: at }),
    db.delete(session).where(eq(session.userId, userId)),
    db.delete(authorApplications).where(eq(authorApplications.userId, userId)),
    db.delete(authorProfiles).where(eq(authorProfiles.userId, userId)),
  ]);
  if (authorStatus !== "none") await db.insert(authorProfiles).values({ userId, publicName: name, publicNameKey: publicNameKey(name), updatedAt: now });
  if (applies) {
    await db.insert(authorApplications).values({
      id: newId(), userId, publicName: name, teaches: "Basic English for work, in short videos.", sampleUrl: "https://example.com/lesson", createdAt: now, updatedAt: now,
    });
  }

  // The learner needs a certificate name before the first certificate; it can't be changed after one.
  const profile = await getMyProfile({ db, userId, now });
  if (!profile.certificateName) {
    await updateMyProfile({ db, userId, now, input: { expectedVersion: profile.version, certificateName: name } });
  }
  return userId;
}

interface SeedCourseOptions {
  context: AuthorContext;
  spec: MockCourse;
}

/** Builds and publishes one course through the real services, so it follows the same rules as a hand-made one. */
async function seedCourse(options: SeedCourseOptions) {
  const { context, spec } = options;
  const { db } = context;
  const { title, summary, description } = spec;
  const existing = (await listCourses(context)).find((course) => course.title === title);
  if (existing) return { id: existing.id, title, href: courseHref(existing.id), created: false };

  const category = (await listCategories({ db })).find((found) => found.slug === spec.category.slug)
    ?? await createCategory({ ...context, input: spec.category });
  const course = await createCourse({ ...context, input: { title } });
  // No mock document holds an image, so the file store is never used.
  const files = {} as Parameters<typeof updateLesson>[0]["files"];

  for (const part of spec.sections) {
    const view = await createSection({ ...context, input: { courseId: course.id, title: part.title } });
    const sectionId = view.sections.at(-1)!.id;
    for (const lesson of part.lessons) {
      const base = { sectionId, title: lesson.title, durationSeconds: lesson.seconds };
      if (lesson.type === "video") {
        await createLesson({ ...context, input: { ...base, type: "video", video: { source: "youtube", ref: lesson.ref } } });
        continue;
      }
      const created = await createLesson({ ...context, input: { ...base, type: lesson.type } });
      if (lesson.type === "document") {
        const input = { id: created.id, expectedVersion: created.version, title: lesson.title, durationSeconds: lesson.seconds, documentBody: await documentJsonToMarkdown(lesson.body) };
        await updateLesson({ ...context, files, input });
        continue;
      }
      for (const question of lesson.questions) {
        await createQuestion({ ...context, input: { pool: "lesson", lessonId: created.id, question } });
      }
    }
    for (const question of part.exam) {
      await createQuestion({ ...context, input: { pool: "exam", sectionId, question } });
    }
  }

  const current = await getCourseView({ ...context, id: course.id });
  const saved = await updateCourse({
    ...context,
    input: { id: course.id, expectedVersion: current.version, title, summary, description, categoryId: category.id, examQuestionsPerTry: 10, examEnabled: spec.sections.some((part) => part.exam.length > 0) },
  });
  await publishCourse({ ...context, input: { id: course.id, expectedVersion: saved.version } });
  return { id: course.id, title, href: courseHref(course.id), created: true };
}

/** A course with one short lesson and no exam. */
function smallCourse(title: string): MockCourse {
  return {
    title,
    category: { name: "Programming", slug: "programming" },
    summary: "One lesson, for trying the admin pages.",
    description: "",
    sections: [{ title: "Start", lessons: [{ type: "video", title: "The only lesson", seconds: 635, ref: "aqz-KE-bpKQ" }], exam: [] }],
  };
}

interface SeedAdminTrailOptions {
  db: Db;
  now: number;
  /** User ids by email. */
  ids: ReadonlyMap<string, string>;
  takenDownCourseId: string;
  reportedCourseId: string;
}

/** An open report for the admin's queue, and the audit rows of the seeded suspension, revoke and takedown (decision 0078). */
async function seedAdminTrail(options: SeedAdminTrailOptions) {
  const { db, now, ids, takenDownCourseId, reportedCourseId } = options;
  const learnerId = ids.get(LEARNER_EMAIL)!;
  await db.batch([
    db.delete(courseReports).where(and(eq(courseReports.courseId, reportedCourseId), eq(courseReports.reporterUserId, learnerId))),
    db.insert(courseReports)
      .values({ id: newId(), courseId: reportedCourseId, reporterUserId: learnerId, reason: "misleading", note: "The second lesson is about something else.", createdAt: now }),
    db.insert(auditEvents)
      .values(([
        { action: "admin.user.suspend", targetType: "user", targetId: ids.get(SUSPENDED_EMAIL)! },
        { action: "admin.author.revoke", targetType: "user", targetId: ids.get(REVOKED_AUTHOR_EMAIL)! },
        { action: "admin.course.takeDown", targetType: "course", targetId: takenDownCourseId },
      ] as const).map((event) => ({ ...event, id: `dev-seed-${event.action}`, actorId: ids.get(DEV_ADMIN_EMAIL)!, metadataJson: "{}", requestId: "dev-seed", createdAt: now })))
      .onConflictDoNothing(),
  ]);
}

export async function seedDevData(options: { db: Db; now: number }) {
  const { db, now } = options;
  const ids = new Map<string, string>();
  for (const spec of DEV_ACCOUNTS) ids.set(spec.email, await resetAccount({ db, spec, now }));

  const contextOf = (email: string): AuthorContext => ({ db, actorId: ids.get(email)!, requestId: "dev-seed", now, afterCommit: () => {} });
  const seeded: { id: string; title: string; href: string; created: boolean }[] = [];
  for (const spec of MOCK_COURSES) seeded.push(await seedCourse({ context: contextOf(AUTHOR_EMAIL), spec }));

  // Two courses no learner can open, for the admin's pages (M28): only the rows, written the way the admin's calls do.
  const revokedCourse = await seedCourse({ context: contextOf(REVOKED_AUTHOR_EMAIL), spec: smallCourse("Course of a revoked author") });
  await db.update(user).set({ authorStatus: "revoked", authorRevokedReason: DEV_REASON }).where(eq(user.id, ids.get(REVOKED_AUTHOR_EMAIL)!));
  const takenDownCourse = await seedCourse({ context: contextOf(SECOND_AUTHOR_EMAIL), spec: smallCourse("Course that was taken down") });
  await db.update(courses).set({ takenDownAt: now, takedownReason: DEV_REASON, takenDownBy: "dev-seed" }).where(eq(courses.id, takenDownCourse.id));
  await seedAdminTrail({ db, now, ids, takenDownCourseId: takenDownCourse.id, reportedCourseId: seeded[0]!.id });

  return {
    password: DEV_PASSWORD,
    accounts: DEV_ACCOUNTS.map(({ role, email }) => ({ role, email })),
    courses: [...seeded, revokedCourse, takenDownCourse],
    adminEmail: DEV_ADMIN_EMAIL,
  };
}
