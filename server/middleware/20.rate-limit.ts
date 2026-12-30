import { defineEventHandler, getRequestHeader, setResponseHeader } from "h3";
import { sendApiError } from "#server/utils/send-api-error";
import { logError } from "#server/utils/log";
import { checkRateLimit, rateLimitRules } from "#server/utils/rate-limit";
import type { RateLimitBinding, RateLimitBindingName } from "#server/utils/rate-limit";

// Workers rate-limit bindings (wrangler.jsonc "ratelimits"); which ones a request counts against is decided by
// rateLimitRules (server/utils/rate-limit.ts):
// - /rpc/*: RATE_LIMIT_RPC, keyed by user when signed in, else by client IP. Generous on purpose: Cambodian
//   mobile carriers put many people behind one IP. A missing or failing limiter lets calls through (logged).
// - quiz.submit: also RATE_LIMIT_QUIZ, per learner and tighter, because every try is stored (M9).
// - exam.saveAnswer: also RATE_LIMIT_EXAM, per learner and tighter (decision 0030). Learners sharing one IP (a
//   school, a mobile network) are counted apart.
// - report.create and courseReport.create: also RATE_LIMIT_REPORT, per learner, 5 a minute together (M12, M28), so one account can't flood the queue.
// - authorApplication.submit: also RATE_LIMIT_APPLY, keyed by client IP, 5 a minute (M27), failing closed.
// - Password and email auth endpoints: RATE_LIMIT_AUTH, keyed by client IP, strict. A missing or failing
//   limiter refuses the request (503): there the limit is the protection.
// - Every other POST under /api/auth except sign-out: RATE_LIMIT_AUTH_OTHER, keyed by client IP, 60 a minute, failing closed.
// - The public lesson format check (M18): RATE_LIMIT_FORMAT, keyed by client IP, 20 a minute. Fails closed (503) like
//   the auth limit: no account is needed, so the limit is the only cost guard.
// - The public course format check (M19): RATE_LIMIT_COURSE_FORMAT, keyed by client IP, 5 a minute, failing closed.
// - The course import API (M22): RATE_LIMIT_API, keyed by client IP, 20 a minute over list, import and replace, failing closed.
// - Approve first, then upload (M26): RATE_LIMIT_DEVICE (codes, 5 a minute per IP), RATE_LIMIT_DEVICE_APPROVE (the Allow
//   page, 10 a minute per user) and RATE_LIMIT_API (the upload), all failing closed.

const warned = new Set<string>();

export default defineEventHandler(async (event) => {
  const actor = event.context.actor;
  const rules = rateLimitRules({
    method: event.method,
    path: event.path,
    ip: getRequestHeader(event, "cf-connecting-ip"),
    userId: actor?.kind === "user" ? actor.userId : null,
  });

  const env = event.context.cloudflare?.env as Partial<Record<RateLimitBindingName, RateLimitBinding>> | undefined;
  for (const rule of rules) {
    const outcome = await checkRateLimit({
      limiter: env?.[rule.binding],
      key: rule.key,
      failClosed: rule.failClosed,
      dev: import.meta.dev,
      onProblem: (problem, error) => {
        // A missing binding is logged once per isolate; a failing limit() every time.
        if (problem === "missing" && warned.has(rule.binding)) return;
        if (problem === "missing") warned.add(rule.binding);
        logError({
          message: `rate limiter ${problem}`,
          error: error ?? new Error(`${rule.binding} not bound`),
          fields: {
          requestId: event.context.requestId,
          binding: rule.binding,
        },
        });
      },
    });

    if (outcome === "limited") {
      setResponseHeader(event, "retry-after", 60);
      return sendApiError({
        event,
        status: 429,
        code: "RATE_LIMITED",
        message: "Too many requests, try again in a minute",
      });
    }
    if (outcome === "unavailable") {
      return sendApiError({ event, status: 503, code: "UNAVAILABLE", message: "Try again later" });
    }
  }
});
