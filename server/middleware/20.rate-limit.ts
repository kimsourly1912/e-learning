import { createError, defineEventHandler, getRequestHeader, setResponseHeader } from "h3";
import { logError } from "#server/utils/log";

// Workers rate-limit binding on the API, keyed by client IP (wrangler.jsonc: RATE_LIMIT_RPC).
// Generous on purpose: Cambodian mobile carriers put many people behind one IP (carrier NAT).
// M3 adds per-user keys for signed-in calls and strict limits on sign-up and password reset.

interface RateLimitBinding {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
}

let warnedMissingBinding = false;

export default defineEventHandler(async (event) => {
  if (!event.path.startsWith("/rpc/")) return;

  const env = event.context.cloudflare?.env as { RATE_LIMIT_RPC?: RateLimitBinding } | undefined;
  const limiter = env?.RATE_LIMIT_RPC;
  if (!limiter) {
    // No binding under `nuxt dev`. In a Worker build it means a config mistake: log it, but don't take
    // the whole site down over a missing limiter.
    if (!import.meta.dev && !warnedMissingBinding) {
      warnedMissingBinding = true;
      logError("rate limiter binding missing", new Error("RATE_LIMIT_RPC not bound"), { requestId: event.context.requestId });
    }
    return;
  }

  const key = getRequestHeader(event, "cf-connecting-ip") ?? "unknown";
  const { success } = await limiter.limit({ key: `rpc:${key}` });
  if (!success) {
    setResponseHeader(event, "retry-after", 60);
    throw createError({ statusCode: 429, statusMessage: "Too Many Requests", data: { code: "RATE_LIMITED" } });
  }
});
