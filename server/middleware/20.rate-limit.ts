import { defineEventHandler, getRequestHeader, setResponseHeader } from "h3";
import type { H3Event } from "h3";
import { sendApiError } from "#server/utils/send-api-error";
import { logError } from "#server/utils/log";
import { cleanPath } from "#server/utils/path";
import { checkRateLimit, STRICT_AUTH_PATHS } from "#server/utils/rate-limit";
import type { RateLimitBinding } from "#server/utils/rate-limit";

// Workers rate-limit bindings (wrangler.jsonc "ratelimits").
// - /rpc/*: RATE_LIMIT_RPC, keyed by user when signed in, else by client IP. Generous on purpose: Cambodian
//   mobile carriers put many people behind one IP. A missing or failing limiter lets calls through (logged).
// - Password and email auth endpoints: RATE_LIMIT_AUTH, keyed by client IP, strict. A missing or failing
//   limiter refuses the request (503): there the limit is the protection.

interface Rule {
  binding: "RATE_LIMIT_RPC" | "RATE_LIMIT_AUTH";
  key: string;
  failClosed: boolean;
}

const warned = new Set<string>();

function ruleFor(event: H3Event): Rule | undefined {
  const ip = getRequestHeader(event, "cf-connecting-ip") ?? "unknown";
  if (event.path.startsWith("/rpc/")) {
    const actor = event.context.actor;
    const key = actor?.kind === "user" ? `rpc:user:${actor.userId}` : `rpc:ip:${ip}`;
    return { binding: "RATE_LIMIT_RPC", key, failClosed: false };
  }
  if (event.method === "POST" && STRICT_AUTH_PATHS.has(cleanPath(event.path))) {
    return { binding: "RATE_LIMIT_AUTH", key: `auth:ip:${ip}`, failClosed: true };
  }
  return undefined;
}

export default defineEventHandler(async (event) => {
  const rule = ruleFor(event);
  if (!rule) return;

  const env = event.context.cloudflare?.env as Partial<Record<Rule["binding"], RateLimitBinding>> | undefined;
  const outcome = await checkRateLimit({
    limiter: env?.[rule.binding],
    key: rule.key,
    failClosed: rule.failClosed,
    dev: import.meta.dev,
    onProblem: (problem, error) => {
      // A missing binding is logged once per isolate; a failing limit() every time.
      if (problem === "missing" && warned.has(rule.binding)) return;
      if (problem === "missing") warned.add(rule.binding);
      logError(`rate limiter ${problem}`, error ?? new Error(`${rule.binding} not bound`), {
        requestId: event.context.requestId,
        binding: rule.binding,
      });
    },
  });

  if (outcome === "limited") {
    setResponseHeader(event, "retry-after", 60);
    return sendApiError(event, { status: 429, code: "RATE_LIMITED", message: "Too many requests, try again in a minute" });
  }
  if (outcome === "unavailable") {
    return sendApiError(event, { status: 503, code: "UNAVAILABLE", message: "Try again later" });
  }
});
