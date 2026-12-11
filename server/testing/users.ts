// Server tests only: user rows for tests that need a profile owner, without going through Better Auth.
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
