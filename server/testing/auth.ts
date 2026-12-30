import { createEmailVerificationToken } from "better-auth/api";
import { createAuth } from "#server/auth/auth";
import type { Auth, CreateAuthOptions } from "#server/auth/auth";
import type { EmailPayload } from "#server/features/outbox";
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
    queueEmail: queueEmail ?? (async (payload) => {
      emails?.push(payload);
    }),
  });
}

export interface SignUpVerifiedOptions {
  auth: Auth;
  email: string;
  password: string;
  /** More fields for the sign-up body. */
  body?: Record<string, unknown>;
}

/** Signs up and opens the emailed link, the only way in for a new address. Returns the user's id and session cookie. */
export async function signUpVerified(options: SignUpVerifiedOptions) {
  const { auth, email, password, body = {} } = options;
  await auth.api.signUpEmail({ body: { email, password, name: "Learner", ...body } });
  const { secret, internalAdapter } = await auth.$context;
  const found = await internalAdapter.findUserByEmail(email);
  if (!found) throw new Error(`No account for ${email}`);
  const token = await createEmailVerificationToken(secret, email, undefined, 60, { userId: found.user.id });
  const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/verify-email?token=${token}`));
  if (response.status !== 200) throw new Error(`The link answered ${response.status}`);
  const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  return { userId: found.user.id, headers: new Headers({ cookie }) };
}
