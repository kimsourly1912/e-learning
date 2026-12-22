import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { createAuth } from "#server/auth/auth";
import { account, user } from "#server/db/schema/auth";
import { authorApplications, authorProfiles } from "#server/db/schema/authors";
import { listCourses } from "#server/features/courses/courses.service";
import { createTestDb } from "#server/testing/db";
import { DEV_ACCOUNTS, DEV_PASSWORD, seedDevData } from "#server/dev/seed";
import { courseHref } from "#shared/utils/lesson-pages";

const NOW = Date.parse("2026-12-15T00:00:00Z");

it("makes every account able to sign in and publishes the courses, and a second run changes no data", { timeout: 30_000 }, async () => {
  const { db } = await createTestDb();
  const first = await seedDevData({ db, now: NOW });
  const [course] = first.courses;
  expect(first.courses).toEqual([{ id: course!.id, title: "Web Development Basics", href: courseHref(course!.id), created: true }]);

  const second = await seedDevData({ db, now: NOW });
  const [admin] = await db.select().from(user).where(eq(user.email, DEV_ACCOUNTS[0].email));
  expect(second.courses).toEqual([{ ...course, created: false }]);
  expect(await listCourses({ db, actorId: admin!.id })).toMatchObject([{ id: course!.id, status: "published" }]);
  expect(await db.select().from(user)).toHaveLength(4);
  expect(await db.select().from(account)).toHaveLength(4);

  expect(await db.select().from(authorProfiles)).toHaveLength(2);
  expect(await db.select().from(authorApplications)).toMatchObject([{ status: "pending", publicName: "Dev Applicant" }]);

  const auth = createAuth({
    db,
    secret: "test-only-secret-that-is-at-least-32-characters",
    baseURL: "http://localhost:3000",
    turnstileSecretKey: "unused",
    dev: true,
    queueEmail: async () => {},
  });
  for (const { email, isAdmin, authorStatus } of DEV_ACCOUNTS) {
    const signedIn = await auth.api.signInEmail({ body: { email, password: DEV_PASSWORD } });
    expect(signedIn.user).toMatchObject({ email, emailVerified: true });
    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(row).toMatchObject({ isAdmin, authorStatus });
  }
});
