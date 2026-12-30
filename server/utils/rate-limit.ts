import { clientIpKey } from "#server/utils/client-ip";
import { cleanPath } from "#server/utils/path";
import { COURSE_IMPORT_API_PATH, COURSE_LIST_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";
import { COURSE_UPLOAD_API_PATH, DEVICE_CODE_API_PATH, DEVICE_TOKEN_API_PATH } from "#shared/device-grants";
import { COURSE_FORMAT_CHECK_PATH } from "#shared/documents/course-file";
import { LESSON_FORMAT_CHECK_PATH } from "#shared/documents/lesson-file";

// The decisions behind server/middleware/20.rate-limit.ts, kept pure so every branch is tested.

/** The Workers rate-limit binding (wrangler.jsonc "ratelimits"). */
export interface RateLimitBinding {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
}

export type RateLimitOutcome = "allow" | "limited" | "unavailable";

export interface CheckRateLimitOptions {
  limiter: RateLimitBinding | undefined;
  key: string;
  /**
   * What to do when the limiter is missing or fails. true (auth routes): refuse, because the limit is the
   * protection. false (general API): let the request through and log, so one limiter error can't turn
   * every API call into an error.
   */
  failClosed: boolean;
  /** Under `nuxt dev` there are no bindings: everything passes. */
  dev: boolean;
  /** Called once per problem (missing binding or a failed limit() call). */
  onProblem: (problem: "missing" | "failed", error?: unknown) => void;
}

export async function checkRateLimit(options: CheckRateLimitOptions): Promise<RateLimitOutcome> {
  const { limiter, key, failClosed, dev, onProblem } = options;
  if (!limiter) {
    if (dev) return "allow";
    onProblem("missing");
    return failClosed ? "unavailable" : "allow";
  }
  try {
    const { success } = await limiter.limit({ key });
    return success ? "allow" : "limited";
  } catch (error) {
    onProblem("failed", error);
    return failClosed ? "unavailable" : "allow";
  }
}

/**
 * Auth endpoints with the strict limit: they check a password or send an email. Every other POST under /api/auth has the
 * default auth limit (rateLimitRules). Better Auth paths under
 * /api/auth, compared after cleanPath (server/utils/path.ts) so "/sign-in//email/" can't slip past.
 */
export const STRICT_AUTH_PATHS = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-up/email",
  "/api/auth/request-password-reset",
  "/api/auth/reset-password",
  "/api/auth/send-verification-email",
]);

/**
 * The one auth POST without a limit. The limits count per IP, and many people can share one: signing out must never be
 * refused because of what others on the same address did.
 */
export const SIGN_OUT_PATH = "/api/auth/sign-out";

/** Password sign-ins per account (server/auth/auth.ts), whatever IP they come from. Not a rule below: it needs the body. */
export const ACCOUNT_LIMIT_BINDING = "RATE_LIMIT_ACCOUNT";

export interface CheckAccountSignInOptions extends Pick<CheckRateLimitOptions, "limiter" | "dev" | "onProblem"> {
  emailHash: string;
}

/** Counts one password sign-in for an account. Fails closed: the limit is the protection. */
export function checkAccountSignIn(options: CheckAccountSignInOptions) {
  const { emailHash, ...rest } = options;
  return checkRateLimit({ ...rest, key: `account:email:${emailHash}`, failClosed: true });
}

/** A lesson quiz submit: every try is saved, so it has its own, tighter limit per learner (M9). */
export const QUIZ_SUBMIT_PATH = "/rpc/quiz/submit";

/**
 * An exam answer save: the call a learner repeats most during a timed try. Counted per learner (never per IP, so a
 * classroom behind one address shares nothing) on top of the general limit, with a cap well under it (decision 0030).
 */
export const EXAM_SAVE_ANSWER_PATH = "/rpc/exam/saveAnswer";

/** A nickname report: 5 a minute per learner (M12), so one account can't flood the author's review queue. */
export const REPORT_CREATE_PATH = "/rpc/report/create";

/** A course report (M28): counted together with nickname reports, for the same reason. */
export const COURSE_REPORT_CREATE_PATH = "/rpc/courseReport/create";

/** An author application (M27): 5 a minute per client IP. Each one is stored and sends emails. */
export const APPLICATION_SUBMIT_PATH = "/rpc/authorApplication/submit";

/** The Allow page's calls (M26): each takes a user code, so together they are what a guesser would call. */
const DEVICE_GRANT_PATHS = new Set(["/rpc/deviceGrant/lookup", "/rpc/deviceGrant/approve", "/rpc/deviceGrant/deny"]);

export type RateLimitBindingName =
  | "RATE_LIMIT_RPC"
  | "RATE_LIMIT_QUIZ"
  | "RATE_LIMIT_EXAM"
  | "RATE_LIMIT_REPORT"
  | "RATE_LIMIT_APPLY"
  | "RATE_LIMIT_AUTH"
  | "RATE_LIMIT_AUTH_OTHER"
  | "RATE_LIMIT_FORMAT"
  | "RATE_LIMIT_COURSE_FORMAT"
  | "RATE_LIMIT_API"
  | "RATE_LIMIT_DEVICE"
  | "RATE_LIMIT_DEVICE_APPROVE";

export interface RateLimitRule {
  binding: RateLimitBindingName;
  key: string;
  failClosed: boolean;
}

export interface RateLimitRulesOptions {
  method: string;
  path: string;
  /** The cf-connecting-ip header. Counted by clientIpKey: an IPv6 address by its /64 network. */
  ip: string | undefined;
  /** The signed-in user from the session, or null for a visitor. Never from the request body. */
  userId: string | null;
}

/**
 * The limits one request counts against, in order. "Client IP" is clientIpKey's: an IPv6 address counts as its /64.
 * - /rpc/*: RATE_LIMIT_RPC, by user when signed in, else by client IP. Fails open.
 * - quiz.submit, signed in: also RATE_LIMIT_QUIZ by user. Each try stores the learner's answers, so without it one
 *   account could fill the database at the general API's rate. A visitor is refused by the procedure (401). Fails
 *   open like the general limit; CI checks the binding is in the built Worker.
 * - exam.saveAnswer, signed in: also RATE_LIMIT_EXAM by user (60 a minute). Fails open like the general limit.
 * - report.create and courseReport.create, signed in: also RATE_LIMIT_REPORT by user (5 a minute). Fails open like the general limit.
 * - authorApplication.submit (M27): also RATE_LIMIT_APPLY by client IP (5 a minute), signed in or not. Fails closed: it
 *   guards the emails and the admin's list.
 * - Password and email auth endpoints: RATE_LIMIT_AUTH by client IP. Fails closed.
 * - Every other POST under /api/auth except sign-out: RATE_LIMIT_AUTH_OTHER by client IP (60 a minute). A default, not a
 *   list, so an endpoint Better Auth adds is covered. Fails closed.
 * - The public lesson format check (M18): RATE_LIMIT_FORMAT by client IP (20 a minute). Fails closed: anyone may call
 *   it with no account, and each call parses and checks a document, so the limit is its only cost guard.
 * - The public course format check (M19): RATE_LIMIT_COURSE_FORMAT by client IP (5 a minute). Fails closed for the same
 *   reason; tighter, because one call unpacks up to 10 MB and checks up to 200 lesson files.
 * - The course import API (M22): RATE_LIMIT_API by client IP (20 a minute), one count for list, import and replace, before the key is read.
 *   Fails closed: it guards the key lookup and the unpacking. Each key has its own limit too (30 an hour, in the key's
 *   row, checked by the plugin's verify).
 * - The device upload (M26): RATE_LIMIT_API too, sharing its count, before the token is read.
 * - Asking for a device code (M26): RATE_LIMIT_DEVICE by client IP (5 a minute). Fails closed: it needs no account and
 *   writes a row.
 * - Polling with a device code (M26): RATE_LIMIT_RPC's 300 a minute by client IP, its own count. One AI polls 12 times a
 *   minute and an office shares an IP, so RATE_LIMIT_API would be too tight. Fails closed: it needs no account.
 * - deviceGrant.* (M26), signed in: also RATE_LIMIT_DEVICE_APPROVE by user (10 a minute), so codes can't be guessed. Fails
 *   closed: the limit is the protection. A visitor is refused by the policy (401).
 */
export function rateLimitRules(options: RateLimitRulesOptions): RateLimitRule[] {
  const { method, path, userId } = options;
  const ip = clientIpKey(options.ip);
  const clean = cleanPath(path);
  if (clean.startsWith("/rpc/")) {
    const rules: RateLimitRule[] = [
      { binding: "RATE_LIMIT_RPC", key: userId ? `rpc:user:${userId}` : `rpc:ip:${ip}`, failClosed: false },
    ];
    if (clean === QUIZ_SUBMIT_PATH && userId) rules.push({ binding: "RATE_LIMIT_QUIZ", key: `quiz:user:${userId}`, failClosed: false });
    if (clean === EXAM_SAVE_ANSWER_PATH && userId) rules.push({ binding: "RATE_LIMIT_EXAM", key: `exam:user:${userId}`, failClosed: false });
    if ((clean === REPORT_CREATE_PATH || clean === COURSE_REPORT_CREATE_PATH) && userId) rules.push({ binding: "RATE_LIMIT_REPORT", key: `report:user:${userId}`, failClosed: false });
    if (clean === APPLICATION_SUBMIT_PATH) rules.push({ binding: "RATE_LIMIT_APPLY", key: `apply:ip:${ip}`, failClosed: true });
    if (DEVICE_GRANT_PATHS.has(clean) && userId) rules.push({ binding: "RATE_LIMIT_DEVICE_APPROVE", key: `device-approve:user:${userId}`, failClosed: true });
    return rules;
  }
  if (method === "POST" && STRICT_AUTH_PATHS.has(clean)) {
    return [{ binding: "RATE_LIMIT_AUTH", key: `auth:ip:${ip}`, failClosed: true }];
  }
  if (method === "POST" && clean.startsWith("/api/auth/") && clean !== SIGN_OUT_PATH) {
    return [{ binding: "RATE_LIMIT_AUTH_OTHER", key: `auth-other:ip:${ip}`, failClosed: true }];
  }
  if (method === "POST" && clean === LESSON_FORMAT_CHECK_PATH) {
    return [{ binding: "RATE_LIMIT_FORMAT", key: `format:ip:${ip}`, failClosed: true }];
  }
  if (method === "GET" && clean === COURSE_LIST_API_PATH) {
    return [{ binding: "RATE_LIMIT_API", key: `api:ip:${ip}`, failClosed: true }];
  }
  if (method === "POST" && (clean === COURSE_IMPORT_API_PATH || clean === COURSE_REPLACE_API_PATH || clean === COURSE_UPLOAD_API_PATH)) {
    return [{ binding: "RATE_LIMIT_API", key: `api:ip:${ip}`, failClosed: true }];
  }
  if (method === "POST" && clean === DEVICE_CODE_API_PATH) {
    return [{ binding: "RATE_LIMIT_DEVICE", key: `device-code:ip:${ip}`, failClosed: true }];
  }
  if (method === "POST" && clean === DEVICE_TOKEN_API_PATH) {
    return [{ binding: "RATE_LIMIT_RPC", key: `device-token:ip:${ip}`, failClosed: true }];
  }
  if (method === "POST" && clean === COURSE_FORMAT_CHECK_PATH) {
    return [{ binding: "RATE_LIMIT_COURSE_FORMAT", key: `course-format:ip:${ip}`, failClosed: true }];
  }
  return [];
}
