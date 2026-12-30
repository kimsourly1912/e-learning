import { apiKey } from "@better-auth/api-key";
import { betterAuth } from "better-auth";
import type { BetterAuthPlugin, User } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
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
import { ACCOUNT_SUSPENDED, PASSWORD_MAX, PASSWORD_MIN } from "#shared/auth";
import { safeReturnPath } from "#shared/utils/return-path";
import { makeRoomForGoogle } from "#server/features/accounts";
import type { EmailPayload } from "#server/features/outbox";
import { ensureProfile } from "#server/features/profiles";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { emailHash } from "#server/utils/email-hash";
import { logError } from "#server/utils/log";
import type { RateLimitOutcome } from "#server/utils/rate-limit";
import { chooseLinkSteps, deleteUserVerificationsStatement, isAdminEmail, isSuspendedUser, verifyByPasswordSteps } from "./account-rows";
import { API_KEY_CONFIG_ID, API_KEY_DISABLED_PATHS } from "./api-key-config";
import { payOnEmailVerified } from "./email-verified";
import { choosePasswordMessage, existingAccountMessage, resetPasswordMessage } from "./emails";
import { sessionHasEnded } from "./session";

// Better Auth, set to the project's rules (decision 0005, decision 0013). Built by createAuth so tests can
// run the real config on SQLite; the Worker builds one instance in server/auth/instance.ts.

/** Idle limit: a session not used for about this long ends. Better Auth moves expires_at while it is used. */
export const SESSION_IDLE_SECONDS = 7 * 24 * 60 * 60;
/** How often a used session's idle limit moves forward (one write per session per day at most). */
export const SESSION_REFRESH_SECONDS = 24 * 60 * 60;
/** Absolute limit: a session ends this long after sign-in, however much it is used. */
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;

/** Auth endpoints that need a Turnstile token (header x-captcha-response): they check a password, create accounts or send mail. */
export const CAPTCHA_ENDPOINTS = ["/sign-in/email", "/sign-up/email", "/request-password-reset", "/send-verification-email"];

/**
 * Better Auth has no absolute session lifetime (decision 0013). This plugin runs before every auth endpoint,
 * the internal ones (update-user, change-password, list-sessions, ...) as well as get-session, and deletes
 * the request's session once it is past absolute_expires_at, or when its user is suspended or
 * unverified (sessionHasEnded). The endpoint then finds no session and refuses.
 */
export function absoluteSessionLimit() {
  const endExpiredSession = createAuthMiddleware(async (ctx) => {
    const current = await getSessionFromCtx(ctx, { disableRefresh: true });
    // Let the endpoint read the session itself, with its own options (refresh, cookie handling).
    ctx.context.session = null;
    if (!current) return;

    const { absoluteExpiresAt } = current.session as { absoluteExpiresAt?: unknown };
    const { suspendedAt, emailVerified } = current.user as { suspendedAt?: unknown; emailVerified?: unknown };
    if (!sessionHasEnded({ absoluteExpiresAt, suspendedAt, emailVerified, now: Date.now() })) return;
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

/** The email in an auth request's body, or null. */
function bodyEmail(body: unknown) {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email : null;
}

interface LimitAccountSignInsOptions {
  ctx: { path: string; body: unknown };
  accountSignInLimit: CreateAuthOptions["accountSignInLimit"];
}

/**
 * Counts a password sign-in against its account, whoever sends it, after the Turnstile check (which runs before every
 * hook). The answer is the same with and without an account behind the email.
 */
async function limitAccountSignIns(options: LimitAccountSignInsOptions) {
  const { ctx, accountSignInLimit } = options;
  if (ctx.path !== "/sign-in/email") return;
  const email = bodyEmail(ctx.body);
  // Better Auth refuses a body without an email itself.
  if (email === null) return;
  const outcome = await accountSignInLimit(await emailHash(email));
  if (outcome === "limited") {
    throw new APIError("TOO_MANY_REQUESTS", { code: "RATE_LIMITED", message: "Too many requests, try again in a minute" }, { "retry-after": "60" });
  }
  if (outcome === "unavailable") throw new APIError("SERVICE_UNAVAILABLE", { code: "UNAVAILABLE", message: "Try again later" });
}

/** The two endpoints that turn a password, or a mailbox, into a way in. */
const PASSWORD_PATHS = ["/sign-in/email", "/request-password-reset"];

/**
 * Admins sign in with Google only (M28, decision 0068). For an admin's address these endpoints get an address no account
 * has, so they do, answer and take as long as for an unknown one: a wrong password's error, the "sent" answer with no
 * email. Nobody can tell from here which address is an admin's. Only the dev server leaves this out (allowAdminPassword).
 */
async function adminsUseGoogleOnly(options: { db: Db; ctx: { path: string; body: unknown } }) {
  const { db, ctx } = options;
  if (!PASSWORD_PATHS.includes(ctx.path)) return;
  const email = bodyEmail(ctx.body);
  if (email === null || !(await isAdminEmail({ db, email }))) return;
  return { context: { body: { ...(ctx.body as object), email: `${crypto.randomUUID()}@unknown.invalid` } } };
}

/**
 * No password from a sign-up request is ever stored (decision 0092): whatever the client sent, the account gets a random one
 * nobody sees. Its owner chooses the password with the emailed link.
 */
function ignoreSignUpPassword(ctx: { path: string; body: unknown }) {
  if (ctx.path !== "/sign-up/email") return;
  return { context: { body: { ...(ctx.body as object), password: crypto.randomUUID() } } };
}

/**
 * Starts the token of every "choose your password" link, so a save with one can sign in. A password reset link's token has no
 * "-" in it, and a reset signs nobody in.
 */
const CHOOSE_TOKEN_PREFIX = "choose-";
/** How long a "choose your password" link works. */
const CHOOSE_LINK_MS = 24 * HOUR_MS;

/**
 * Better Auth's own verification endpoint. Every link of this app leads to choosing a password (decision 0092), so nothing
 * needs it and it is off. server/routes/api/auth/verify-email.get.ts answers its address.
 */
const VERIFY_LINK_PATH = "/verify-email";

type SavedPasswordUser = User & { isAdmin?: unknown; authorStatus?: unknown };

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
}

export interface QueueEmailOptions {
  payload: EmailPayload;
  /** Writes that belong to the email: all of them happen with it, or none when it isn't queued. */
  alongside?: BatchStep[];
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
  /** Lets an admin use a password. Only instance.ts sets it, to import.meta.dev, which is false in every build (decision 0087). */
  allowAdminPassword?: boolean;
  /**
   * Counts one password sign-in for an account, by the hash of its email, and says if it may go on. Required, so no
   * caller can leave the limit out by accident.
   */
  accountSignInLimit: (emailHash: string) => Promise<RateLimitOutcome>;
  /** Puts an email in the outbox. Never sends inline and never logs the payload (it holds a one-time link). */
  queueEmail: (options: QueueEmailOptions) => Promise<void>;
}

export function createAuth(options: CreateAuthOptions) {
  const { db, secret, baseURL, google, turnstileSecretKey, turnstileVerifyUrl, dev, allowAdminPassword = false, accountSignInLimit, queueEmail } = options;

  const beforeEndpoint = createAuthMiddleware(async (ctx) => {
    // First, on the address as it was sent: an admin's is replaced below, and would then never reach its limit.
    await limitAccountSignIns({ ctx, accountSignInLimit });
    if (ctx.path === "/sign-up/email") return ignoreSignUpPassword(ctx);
    if (!allowAdminPassword) return adminsUseGoogleOnly({ db, ctx });
  });

  /**
   * Emails a "choose your password" link. It is a password reset token with a longer life, so Better Auth's reset endpoints
   * serve it: opening the link only leads to the page, saving the password uses the token up. The token's row is written
   * with the email, or not at all.
   */
  async function sendChooseLink(options: { user: { id: string; email: string }; returnTo: unknown }) {
    const { user: owner, returnTo } = options;
    const now = Date.now();
    const token = `${CHOOSE_TOKEN_PREFIX}${crypto.randomUUID()}`;
    const page = `/verify-email?returnTo=${encodeURIComponent(safeReturnPath(returnTo))}`;
    const url = `${baseURL}/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent(page)}`;
    await queueEmail({
      payload: choosePasswordMessage({ to: owner.email, url }),
      alongside: chooseLinkSteps({ db, userId: owner.id, token, now, expiresAt: now + CHOOSE_LINK_MS }),
    });
  }

  /**
   * Called for a new sign-up, "Send a new link" and a new Google account Google hasn't verified. Better Auth's own link and
   * token are dropped (VERIFY_LINK_PATH); only the callback address in it is ours.
   */
  async function sendVerificationEmail(data: { user: { id: string; email: string }; url: string }) {
    await sendChooseLink({ user: data.user, returnTo: new URL(data.url).searchParams.get("callbackURL") });
  }

  async function sendResetPassword(data: { user: { email: string }; url: string }) {
    await queueEmail({ payload: resetPasswordMessage({ to: data.user.email, url: data.url }) });
  }

  /**
   * A sign-up for an address that has an account. Nobody verified it: one more link. Verified: nothing changes, and only the
   * address's owner hears about it.
   */
  async function existingUserSignUp(options: { user: { id: string; email: string; emailVerified: boolean }; request?: Request }) {
    const { user: owner, request } = options;
    if (!owner.emailVerified) {
      const body = (await request?.json().catch(() => null)) as { callbackURL?: unknown } | null | undefined;
      return sendChooseLink({ user: owner, returnTo: body?.callbackURL });
    }
    await queueEmail({ payload: existingAccountMessage({ to: owner.email, signInUrl: `${baseURL}/sign-in`, resetUrl: `${baseURL}/reset-password` }) });
  }

  /** Requests whose saved password just verified an account, with its user, for signInAfterChoosing. */
  const verifiedBy = new WeakMap<Request, SavedPasswordUser>();

  /**
   * Better Auth has saved the new password and ended the sessions. A finished save proves the mailbox, so it verifies the
   * account, and it ends the account's other links.
   */
  async function passwordSaved(options: { user: SavedPasswordUser; request?: Request }) {
    const { user: owner, request } = options;
    if (owner.emailVerified) {
      await deleteUserVerificationsStatement({ db, userId: owner.id });
      return;
    }
    try {
      await runBatch({ db, steps: verifyByPasswordSteps({ db, userId: owner.id, now: Date.now() }) });
    } catch (error) {
      // The account was replaced or deleted at the same moment.
      if (isBatchGuardError(error)) throw new APIError("BAD_REQUEST", { code: "INVALID_TOKEN", message: "Invalid token" });
      throw error;
    }
    await afterEmailVerification(owner);
    if (request) verifiedBy.set(request, owner);
  }

  /**
   * Better Auth's reset makes no session. The person who just chose the first password with the emailed link gets one, through
   * beforeSession like every other sign-in.
   */
  const signInAfterChoosing = createAuthMiddleware(async (ctx) => {
    if (ctx.path !== "/reset-password" || !ctx.request) return;
    const owner = verifiedBy.get(ctx.request);
    const { token } = ctx.body as { token?: unknown };
    if (!owner || typeof token !== "string" || !token.startsWith(CHOOSE_TOKEN_PREFIX)) return;
    const created = await ctx.context.internalAdapter.createSession(owner.id);
    await setSessionCookie(ctx, { session: created, user: { ...owner, emailVerified: true } });
  });

  /**
   * Google's side of the replacement: Better Auth calls this after it has checked Google's answer and right before it looks
   * for an account with the address. Without it a sign-in would stop at account_not_linked. Stores no extra field.
   */
  async function beforeGoogleAccount(profile: { email?: string | null; emailVerified: boolean }) {
    if (profile.email && profile.emailVerified === true) await makeRoomForGoogle({ db, email: profile.email });
    return null;
  }

  /** Pays what was earned before verifying and issues waiting certificates (M12, decision 0006). */
  async function afterEmailVerification(verified: { id: string; isAdmin?: unknown; authorStatus?: unknown }) {
    await payOnEmailVerified({ db, user: verified, now: Date.now() });
  }

  /** Every new session passes here, whatever the sign-in method: email, Google, or a password chosen with the emailed link. */
  async function beforeSession(data: Record<string, unknown> & { userId: string }) {
    // Better Auth answers this as a 403, or on Google's way back as ?error=ACCOUNT_SUSPENDED. The caller has proved who
    // they are by now, so it tells a stranger nothing.
    if (await isSuspendedUser({ db, userId: data.userId })) {
      throw new APIError("FORBIDDEN", { code: ACCOUNT_SUSPENDED, message: "This account is suspended" });
    }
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
    disabledPaths: [...API_KEY_DISABLED_PATHS, VERIFY_LINK_PATH],
    emailAndPassword: {
      enabled: true,
      // Nobody signs in before the address is verified, and a sign-up answers the same for every address (decision 0091).
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword,
      onPasswordReset: ({ user: owner }, request) => passwordSaved({ user: owner, request }),
      onExistingUserSignUp: ({ user: owner }, request) => existingUserSignUp({ user: owner, request }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail,
    },
    // Google accounts come in verified (Google's email_verified claim); one that isn't gets no session until its
    // address is verified. Google links to an existing password account only if that account is verified (Better Auth's
    // default); an unverified one is removed first and never linked (decision 0091).
    socialProviders: google
      ? {
          google: {
            clientId: google.clientId,
            clientSecret: google.clientSecret,
            requireEmailVerification: true,
            getAccountFields: (_tokens, profile) => beforeGoogleAccount(profile),
          },
        }
      : {},
    // The state of a started Google sign-in is an encrypted cookie, so starting one writes no row (decision 0090).
    account: { storeStateStrategy: "cookie" },
    user: {
      additionalFields: {
        // M27 (decision 0067). input: false makes sign-up and user updates refuse or drop them: is_admin is set only by
        // `pnpm admin:grant`, the rest only by the admin's procedures.
        isAdmin: { type: "boolean", required: false, defaultValue: false, input: false },
        authorStatus: { type: "string", required: false, defaultValue: "none", input: false },
        authorRevokedReason: { type: "string", required: false, input: false, returned: false },
        // Returned, so the session read sees it without a second query (sessionHasEnded). A live session's is always null.
        suspendedAt: { type: "date", required: false, input: false },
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
    hooks: { before: beforeEndpoint, after: signInAfterChoosing },
    databaseHooks: {
      session: { create: { before: beforeSession } },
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
