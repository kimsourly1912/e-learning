// The decision behind server/middleware/20.rate-limit.ts, kept pure so every branch is tested.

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
 * Auth endpoints with the strict limit: they check a password or send an email. Better Auth paths under
 * /api/auth, compared after cleanPath (server/utils/path.ts) so "/sign-in//email/" can't slip past.
 */
export const STRICT_AUTH_PATHS = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-up/email",
  "/api/auth/request-password-reset",
  "/api/auth/reset-password",
  "/api/auth/send-verification-email",
]);
