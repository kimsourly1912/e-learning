import { apiKey } from "@better-auth/api-key";
import { betterAuth } from "better-auth";
import type { BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { captcha } from "better-auth/plugins";
import { account, apikey, session, user, verification } from "#server/db/schema/auth";
import {
  API_KEY_CALLS_PER_HOUR,
  API_KEY_EXPIRY_DAYS,
  API_KEY_NAME_MAX,
  API_KEY_NAME_MIN,
  API_KEY_PREFIX,
  API_KEY_RANDOM_LENGTH,
} from "#shared/api-keys";
import { PASSWORD_MAX, PASSWORD_MIN } from "#shared/auth";
import type { EmailPayload } from "#server/features/outbox";
import { ensureProfile } from "#server/features/profiles";
import type { Db } from "#server/utils/db";
import { logError } from "#server/utils/log";
import { API_KEY_CONFIG_ID, API_KEY_DISABLED_PATHS } from "./api-key-config";
import { payOnEmailVerified } from "./email-verified";
import { resetPasswordMessage, verifyEmailMessage } from "./emails";

// Better Auth, set to the project's rules (decision 0005, decision 0013). Built by createAuth so tests can
// run the real config on SQLite; the Worker builds one instance in server/auth/instance.ts.

/** Idle limit: a session not used for about this long ends. Better Auth moves expires_at while it is used. */
export const SESSION_IDLE_SECONDS = 7 * 24 * 60 * 60;
/** How often a used session's idle limit moves forward (one write per session per day at most). */
export const SESSION_REFRESH_SECONDS = 24 * 60 * 60;
/** Absolute limit: a session ends this long after sign-in, however much it is used. */
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;

/** Auth endpoints that need a Turnstile token (header x-captcha-response): they create accounts or send mail. */
export const CAPTCHA_ENDPOINTS = ["/sign-up/email", "/request-password-reset", "/send-verification-email"];

/**
 * Better Auth has no absolute session lifetime (decision 0013). This plugin runs before every auth endpoint,
 * the internal ones (update-user, change-password, list-sessions, ...) as well as get-session, and deletes
 * the request's session once it is past absolute_expires_at. The endpoint then finds no session and refuses.
 */
export function absoluteSessionLimit() {
  const endExpiredSession = createAuthMiddleware(async (ctx) => {
    const current = await getSessionFromCtx(ctx, { disableRefresh: true });
    // Let the endpoint read the session itself, with its own options (refresh, cookie handling).
    ctx.context.session = null;
    if (!current) return;

    const raw = (current.session as { absoluteExpiresAt?: Date | string | number | null }).absoluteExpiresAt;
    const limit = raw == null ? Number.NaN : new Date(raw).getTime();
    // A missing or unreadable limit counts as expired: fail closed.
    if (Number.isFinite(limit) && limit > Date.now()) return;
    await ctx.context.internalAdapter.deleteSession(current.session.token);
  });

  return {
    id: "absolute-session-limit",
    hooks: {
      before: [{ matcher: () => true, handler: endExpiredSession }],
    },
  } satisfies BetterAuthPlugin;
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * API keys for course import (M22, decision 0058). Keys are made only by server calls (apiKey.create), which always
 * send expiresIn and the permissions; a key is never a session (enableSessionForAPIKeys off, written out), so a key in
 * any header is ignored by every endpoint and by the session read of /rpc.
 */
function courseImportApiKeys() {
  return apiKey({
    configId: API_KEY_CONFIG_ID,
    defaultPrefix: API_KEY_PREFIX,
    defaultKeyLength: API_KEY_RANDOM_LENGTH,
    // The first characters (prefix included) stay readable in the list, so the author can tell keys apart.
    startingCharactersConfig: { shouldStore: true, charactersLength: 8 },
    requireName: true,
    minimumNameLength: API_KEY_NAME_MIN,
    maximumNameLength: API_KEY_NAME_MAX,
    enableSessionForAPIKeys: false,
    // Only the SHA-256 hash is stored (the plugin's default, written out).
    disableKeyHashing: false,
    enableMetadata: false,
    // Rate-limit counts, expired-key deletes and last-used times are written before the answer, not after it.
    deferUpdates: false,
    // In days. No default: the service always sends one of 7, 30 or 90 days, and the table refuses a key without one.
    keyExpiration: {
      defaultExpiresIn: null,
      disableCustomExpiresTime: false,
      minExpiresIn: Math.min(...API_KEY_EXPIRY_DAYS),
      maxExpiresIn: Math.max(...API_KEY_EXPIRY_DAYS),
    },
    // Per key, in the key's row (requestCount, lastRequest). Better Auth's global limiter stays off (rateLimit below).
    rateLimit: { enabled: true, timeWindow: HOUR_MS, maxRequests: API_KEY_CALLS_PER_HOUR },
  });
}

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
}

export interface CreateAuthOptions {
  db: Db;
  /** Signs cookies and tokens. A long random value from a Worker secret. */
  secret: string;
  /** The site URL, for example https://staging.learn.angder.app. Links in emails start with it. */
  baseURL: string;
  /** Leave out to turn Google sign-in off (its button then fails with a clear error). */
  google?: GoogleCredentials;
  /** An empty value refuses every captcha-protected request: a missing key never turns protection off. */
  turnstileSecretKey: string;
  /** Tests point Turnstile at a fake. */
  turnstileVerifyUrl?: string;
  /** True only under `nuxt dev` (plain http cookies on localhost). */
  dev: boolean;
  /** Puts an email in the outbox. Never sends inline and never logs the payload (it holds a one-time link). */
  queueEmail: (payload: EmailPayload) => Promise<void>;
}

export function createAuth(options: CreateAuthOptions) {
  const { db, secret, baseURL, google, turnstileSecretKey, turnstileVerifyUrl, dev, queueEmail } = options;

  async function sendVerificationEmail(data: { user: { email: string }; url: string }) {
    await queueEmail(verifyEmailMessage({ to: data.user.email, url: data.url }));
  }

  async function sendResetPassword(data: { user: { email: string }; url: string }) {
    await queueEmail(resetPasswordMessage({ to: data.user.email, url: data.url }));
  }

  async function afterEmailVerification(verified: { id: string; isAdmin?: unknown; authorStatus?: unknown }) {
    await payOnEmailVerified({ db, user: verified, now: Date.now() });
  }

  async function addAbsoluteLimit(data: Record<string, unknown>) {
    return { data: { ...data, absoluteExpiresAt: new Date(Date.now() + SESSION_ABSOLUTE_MS) } };
  }

  async function makeProfile(created: { id: string }) {
    // Outside our batch by nature. If it fails, the first profile read makes the row.
    try {
      await ensureProfile({ db, userId: created.id, now: Date.now() });
    } catch (error) {
      logError({ message: "profile not made at sign-up", error, fields: { userId: created.id } });
    }
  }

  return betterAuth({
    appName: "E-learning",
    baseURL,
    basePath: "/api/auth",
    secret,
    trustedOrigins: [baseURL],
    database: drizzleAdapter(db, { provider: "sqlite", schema: { user, session, account, verification, apikey } }),
    telemetry: { enabled: false },
    // Rate limits are Workers rate-limit bindings in server/middleware/20.rate-limit.ts, shared by every
    // isolate. Better Auth's own limiter keeps counts in one isolate's memory, so it is off.
    rateLimit: { enabled: false },
    disabledPaths: [...API_KEY_DISABLED_PATHS],
    emailAndPassword: {
      enabled: true,
      // Learners study right away; verification gates points, the leaderboard and certificates (spec).
      requireEmailVerification: false,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword,
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail,
      // Pays what was earned before verifying and issues waiting certificates (M12, decision 0006).
      afterEmailVerification,
    },
    // Google accounts come in verified (Google's email_verified claim). Implicit linking to an existing
    // email/password account needs that account to be verified first (Better Auth's default), so nobody can
    // pre-register a victim's email and have their Google sign-in land in that account.
    socialProviders: google ? { google: { clientId: google.clientId, clientSecret: google.clientSecret } } : {},
    user: {
      additionalFields: {
        // M27 (decision 0067). input: false makes sign-up and user updates refuse or drop them: is_admin is set only by
        // `pnpm admin:grant`, author_status only by the authors feature, the suspension fields by M28.
        isAdmin: { type: "boolean", required: false, defaultValue: false, input: false },
        authorStatus: { type: "string", required: false, defaultValue: "none", input: false },
        suspendedAt: { type: "date", required: false, input: false, returned: false },
        suspendedReason: { type: "string", required: false, input: false, returned: false },
        suspendedBy: { type: "string", required: false, input: false, returned: false },
      },
    },
    session: {
      expiresIn: SESSION_IDLE_SECONDS,
      updateAge: SESSION_REFRESH_SECONDS,
      // No cookie cache: every request reads the session row, so a revoked session ends at once.
      cookieCache: { enabled: false },
      additionalFields: {
        absoluteExpiresAt: { type: "date", required: true, input: false },
      },
    },
    databaseHooks: {
      session: { create: { before: addAbsoluteLimit } },
      user: { create: { after: makeProfile } },
    },
    advanced: {
      useSecureCookies: !dev,
      defaultCookieAttributes: { httpOnly: true, secure: !dev, sameSite: "lax" },
      // Cloudflare sets this header; anything a client sends is replaced at the edge.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    plugins: [
      absoluteSessionLimit(),
      captcha({
        provider: "cloudflare-turnstile",
        secretKey: turnstileSecretKey,
        endpoints: CAPTCHA_ENDPOINTS,
        siteVerifyURLOverride: turnstileVerifyUrl,
      }),
      courseImportApiKeys(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
