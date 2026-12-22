// Dev server data: an admin who is also an author, a second author, an applicant with a waiting request, a learner, and
// the mock courses (the first author's). Run by `pnpm dev:seed` (server/dev/seed-task.ts,
// registered for `nuxt dev` only, so none of this is in a deployed Worker). Safe to run again: the accounts go back
// to their known state and courses that exist are left alone.
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { account, session, user } from "#server/db/schema/auth";
import { authorApplications, authorProfiles } from "#server/db/schema/authors";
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

export const DEV_ACCOUNTS = [
  { role: "admin and author", email: "author@gmail.com", name: "Dev Author", isAdmin: true, authorStatus: "active", applies: false },
  { role: "second author", email: "author2@gmail.com", name: "Second Author", isAdmin: false, authorStatus: "active", applies: false },
  { role: "applicant", email: "applicant@gmail.com", name: "Dev Applicant", isAdmin: false, authorStatus: "none", applies: true },
  { role: "learner", email: "learner@gmail.com", name: "Dev Learner", isAdmin: false, authorStatus: "none", applies: false },
] as const;

interface ResetAccountOptions {
  db: Db;
  spec: (typeof DEV_ACCOUNTS)[number];
  now: number;
}

/**
 * Makes the account or puts it back: verified email, the dev password, its role, its author profile or waiting request,
 * signed out.
 */
async function resetAccount(options: ResetAccountOptions) {
  const { db, spec, now } = options;
  const { email, name, isAdmin, authorStatus, applies } = spec;
  const at = new Date(now);
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  const userId = existing?.id ?? newId();
  const password = await hashPassword(DEV_PASSWORD);

  await db.batch([
    db.insert(user)
      .values({ id: userId, name, email, emailVerified: true, isAdmin, authorStatus, createdAt: at, updatedAt: at })
      .onConflictDoUpdate({ target: user.id, set: { emailVerified: true, isAdmin, authorStatus, updatedAt: at } }),
    db.delete(account).where(and(eq(account.userId, userId), eq(account.providerId, "credential"))),
    db.insert(account)
      .values({ id: newId(), accountId: userId, providerId: "credential", userId, password, createdAt: at, updatedAt: at }),
    db.delete(session).where(eq(session.userId, userId)),
    db.delete(authorApplications).where(eq(authorApplications.userId, userId)),
    db.delete(authorProfiles).where(eq(authorProfiles.userId, userId)),
  ]);
  if (authorStatus === "active") await db.insert(authorProfiles).values({ userId, publicName: name, updatedAt: now });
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
    input: { id: course.id, expectedVersion: current.version, title, summary, description, categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true },
  });
  await publishCourse({ ...context, input: { id: course.id, expectedVersion: saved.version } });
  return { id: course.id, title, href: courseHref(course.id), created: true };
}

export async function seedDevData(options: { db: Db; now: number }) {
  const { db, now } = options;
  const ids: string[] = [];
  for (const spec of DEV_ACCOUNTS) ids.push(await resetAccount({ db, spec, now }));

  const context: AuthorContext = { db, actorId: ids[0]!, requestId: "dev-seed", now, afterCommit: () => {} };
  const courses: { id: string; title: string; href: string; created: boolean }[] = [];
  for (const spec of MOCK_COURSES) courses.push(await seedCourse({ context, spec }));

  return {
    password: DEV_PASSWORD,
    accounts: DEV_ACCOUNTS.map(({ role, email }) => ({ role, email })),
    courses,
  };
}
