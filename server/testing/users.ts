// Server tests only: user rows for tests that need a profile owner, without going through Better Auth.
import { eq } from "drizzle-orm";
import { user } from "#server/db/schema/auth";
import type { Db } from "#server/utils/db";

export interface InsertTestUserOptions {
  db: Db;
  id: string;
  emailVerified?: boolean;
}

export async function insertTestUser(options: InsertTestUserOptions) {
  const { db, id, emailVerified = false } = options;
  const now = new Date();
  await db.insert(user).values({ id, name: id, email: `${id}@example.com`, emailVerified, createdAt: now, updatedAt: now });
}

/** The author of the course fixtures (server/features/courses/tests/fixtures.ts authorContext). */
export const TEST_AUTHOR_ID = "author-1";

/** An active author with a verified email and no public name. */
export async function insertTestAuthor(options: { db: Db; id?: string }) {
  const { db, id = TEST_AUTHOR_ID } = options;
  await insertTestUser({ db, id, emailVerified: true });
  await db.update(user).set({ authorStatus: "active" }).where(eq(user.id, id));
}
