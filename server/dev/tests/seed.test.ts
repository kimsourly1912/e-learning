import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { createAuth } from "#server/auth/auth";
import { auditEvents } from "#server/db/schema/audit";
import { account, user } from "#server/db/schema/auth";
import { authorApplications, authorProfiles } from "#server/db/schema/authors";
import { courses } from "#server/db/schema/courses";
import { courseReports } from "#server/db/schema/reports";
import { listCatalog } from "#server/features/courses/catalog.service";
import { listCourses } from "#server/features/courses/courses.service";
import { createTestDb } from "#server/testing/db";
import { DEV_ACCOUNTS, DEV_ADMIN_EMAIL, DEV_PASSWORD, seedDevData } from "#server/dev/seed";
import { ACCOUNT_SUSPENDED } from "#shared/auth";
import { courseHref } from "#shared/utils/lesson-pages";

const NOW = Date.parse("2026-12-15T00:00:00Z");

it("makes the accounts, each able to sign in unless suspended, and the courses; a second run changes no data", { timeout: 30_000 }, async () => {
  const { db } = await createTestDb();
  const first = await seedDevData({ db, now: NOW });
  const [course] = first.courses;
  expect(first.courses).toEqual([
    { id: course!.id, title: "Web Development Basics", href: courseHref(course!.id), created: true },
    expect.objectContaining({ title: "Course of a revoked author", created: true }),
    expect.objectContaining({ title: "Course that was taken down", created: true }),
  ]);
  expect(first.adminEmail).toBe(DEV_ADMIN_EMAIL);

  const second = await seedDevData({ db, now: NOW });
  const [firstAuthor] = await db.select().from(user).where(eq(user.email, "author@gmail.com"));
  expect(second.courses).toEqual(first.courses.map((item) => ({ ...item, created: false })));
  expect(await db.select().from(courses)).toHaveLength(3);
  expect(await listCourses({ db, actorId: firstAuthor!.id })).toMatchObject([{ id: course!.id, status: "published" }]);
  expect(await db.select().from(user)).toHaveLength(7);
  expect(await db.select().from(account)).toHaveLength(7);

  const profiles = await db.select().from(authorProfiles);
  expect(profiles.map((row) => row.publicNameKey).sort()).toEqual(["devauthor", "revokedauthor", "secondauthor"]);
  expect(await db.select().from(courseReports)).toMatchObject([{ courseId: course!.id, status: "open", reason: "misleading" }]);
  const admin = (await db.select().from(auditEvents)).filter((row) => row.action.startsWith("admin."));
  expect(admin.map((row) => row.action).sort()).toEqual(["admin.author.revoke", "admin.course.takeDown", "admin.user.suspend"]);
  expect(await db.select().from(authorApplications)).toMatchObject([{ status: "pending", publicName: "Dev Applicant" }]);

  // Learners find the first course only: the others are a revoked author's and a taken-down one (M28).
  expect((await listCatalog({ db, input: {} })).courses.map((item) => item.id)).toEqual([course!.id]);

  const authOptions = {
    db,
    secret: "test-only-secret-that-is-at-least-32-characters",
    baseURL: "http://localhost:3000",
    turnstileSecretKey: "unused",
    dev: true,
    accountSignInLimit: async () => "allow" as const,
    queueEmail: async () => {},
  };
  const auth = createAuth(authOptions);
  for (const { email, authorStatus, suspended = false } of DEV_ACCOUNTS) {
    const signIn = auth.api.signInEmail({ body: { email, password: DEV_PASSWORD } });
    if (suspended) await expect(signIn).rejects.toMatchObject({ body: { code: ACCOUNT_SUSPENDED } });
    else expect((await signIn).user).toMatchObject({ email, emailVerified: true });
    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(row).toMatchObject({ isAdmin: false, authorStatus, authorRevokedReason: authorStatus === "revoked" ? expect.any(String) : null });
  }

  // Once the script has granted the flag, the password works only where allowAdminPassword is on: the dev server (0087).
  await db.update(user).set({ isAdmin: true }).where(eq(user.email, DEV_ADMIN_EMAIL));
  const body = { email: DEV_ADMIN_EMAIL, password: DEV_PASSWORD };
  await expect(auth.api.signInEmail({ body })).rejects.toMatchObject({ body: { code: "INVALID_EMAIL_OR_PASSWORD" } });
  const devAuth = createAuth({ ...authOptions, allowAdminPassword: true });
  expect((await devAuth.api.signInEmail({ body })).user).toMatchObject({ email: DEV_ADMIN_EMAIL });
});
