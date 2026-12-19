import { createAuth } from "#server/auth/auth";
import type { EmailPayload } from "#server/features/outbox";
import type { Db } from "#server/utils/db";

// Server tests only: the real Better Auth config (createAuth) on a test database.

export const TEST_AUTH_BASE_URL = "http://localhost:3000";

export interface CreateTestAuthOptions {
  db: Db;
  /** Collects queued emails; left out, they are dropped. */
  emails?: EmailPayload[];
}

export function createTestAuth(options: CreateTestAuthOptions) {
  const { db, emails } = options;
  return createAuth({
    db,
    secret: "test-secret-test-secret-test-secret-123",
    baseURL: TEST_AUTH_BASE_URL,
    turnstileSecretKey: "turnstile-test-secret",
    turnstileVerifyUrl: "https://turnstile.test/siteverify",
    dev: true,
    queueEmail: async (payload) => {
      emails?.push(payload);
    },
  });
}
