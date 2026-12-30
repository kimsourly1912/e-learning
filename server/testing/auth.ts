import { eq } from "drizzle-orm";
import { createAuth } from "#server/auth/auth";
import type { Auth, CreateAuthOptions, QueueEmailOptions } from "#server/auth/auth";
import { user, verification } from "#server/db/schema/auth";
import type { EmailPayload } from "#server/features/outbox";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";

// Server tests only: the real Better Auth config (createAuth) on a test database.

export const TEST_AUTH_BASE_URL = "http://localhost:3000";

export interface CreateTestAuthOptions {
  db: Db;
  /** Collects queued emails; left out, they are dropped. */
  emails?: EmailPayload[];
  /** Replaces the collecting of emails, for example with the real queueAccountEmail. */
  queueEmail?: CreateAuthOptions["queueEmail"];
  /** Left out, every password sign-in may go on. */
  accountSignInLimit?: CreateAuthOptions["accountSignInLimit"];
}

export function createTestAuth(options: CreateTestAuthOptions) {
  const { db, emails, queueEmail, accountSignInLimit = async () => "allow" } = options;
  return createAuth({
    db,
    secret: "test-secret-test-secret-test-secret-123",
    baseURL: TEST_AUTH_BASE_URL,
    turnstileSecretKey: "turnstile-test-secret",
    turnstileVerifyUrl: "https://turnstile.test/siteverify",
    dev: true,
    google: { clientId: "google-client", clientSecret: "google-secret" },
    accountSignInLimit,
    queueEmail: queueEmail ?? collectEmails({ db, emails }),
  });
}

/** A queueEmail that keeps the emails in a list, with no daily limit, and does the writes that belong to them. */
export function collectEmails(options: { db: Db; emails?: EmailPayload[] }) {
  const { db, emails } = options;
  return async (queued: QueueEmailOptions) => {
    const { payload, alongside = [] } = queued;
    await runBatch({ db, steps: alongside });
    emails?.push(payload);
  };
}

export interface SignUpVerifiedOptions {
  auth: Auth;
  db: Db;
  email: string;
  password: string;
  /** More fields for the sign-up body. */
  body?: Record<string, unknown>;
}

/**
 * Signs up and chooses the password with the emailed link, the only way in for a new address (decision 0092). Returns the
 * user's id and session cookie.
 */
export async function signUpVerified(options: SignUpVerifiedOptions) {
  const { auth, db, email, password, body = {} } = options;
  await auth.api.signUpEmail({ body: { email, password: "", name: "Learner", ...body } });
  const row = await db
    .select({ userId: user.id, identifier: verification.identifier })
    .from(verification)
    .innerJoin(user, eq(user.id, verification.value))
    .where(eq(user.email, email.toLowerCase()))
    .get();
  if (!row) throw new Error(`No link for ${email}`);
  const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/reset-password`, {
    method: "POST",
    headers: { "content-type": "application/json", "origin": TEST_AUTH_BASE_URL },
    body: JSON.stringify({ token: row.identifier.replace("reset-password:", ""), newPassword: password }),
  }));
  if (response.status !== 200) throw new Error(`Saving the password answered ${response.status}`);
  const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  return { userId: row.userId, headers: new Headers({ cookie }) };
}
