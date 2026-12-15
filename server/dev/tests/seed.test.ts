import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { createAuth } from "#server/auth/auth";
import { account, user } from "#server/db/schema/auth";
import { listCourses } from "#server/features/courses/courses.service";
import { createTestDb } from "#server/testing/db";
import { DEV_ACCOUNTS, DEV_PASSWORD, seedDevData } from "#server/dev/seed";

const NOW = Date.parse("2026-12-15T00:00:00Z");

it("makes both accounts able to sign in and publishes the courses, and a second run changes no data", { timeout: 30_000 }, async () => {
  const { db } = await createTestDb();
  const first = await seedDevData({ db, now: NOW });
  expect(first.courses).toEqual([{ slug: "web-development-basics", created: true }]);

  const second = await seedDevData({ db, now: NOW });
  expect(second.courses).toEqual([{ slug: "web-development-basics", created: false }]);
  expect(await listCourses({ db })).toMatchObject([{ slug: "web-development-basics", status: "published" }]);
  expect(await db.select().from(user)).toHaveLength(2);
  expect(await db.select().from(account)).toHaveLength(2);

  const auth = createAuth({
    db,
    secret: "test-only-secret-that-is-at-least-32-characters",
    baseURL: "http://localhost:3000",
    turnstileSecretKey: "unused",
    dev: true,
    queueEmail: async () => {},
  });
  for (const { email, isAuthor } of DEV_ACCOUNTS) {
    const signedIn = await auth.api.signInEmail({ body: { email, password: DEV_PASSWORD } });
    expect(signedIn.user).toMatchObject({ email, emailVerified: true });
    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(row?.isAuthor).toBe(isAuthor);
  }
});
