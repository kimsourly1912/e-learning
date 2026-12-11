import { describe, expect, it, vi } from "vitest";
import { cleanPath } from "#server/utils/path";
import { checkRateLimit, QUIZ_SUBMIT_PATH, rateLimitRules, STRICT_AUTH_PATHS } from "#server/utils/rate-limit";
import type { RateLimitBinding } from "#server/utils/rate-limit";

const allowing: RateLimitBinding = { limit: async () => ({ success: true }) };
const refusing: RateLimitBinding = { limit: async () => ({ success: false }) };
const failing: RateLimitBinding = { limit: async () => { throw new Error("limiter down"); } };

describe("checkRateLimit", () => {
  it("allows or limits by the binding's answer", async () => {
    const base = { key: "k", failClosed: false, dev: false, onProblem: () => {} };
    expect(await checkRateLimit({ ...base, limiter: allowing })).toBe("allow");
    expect(await checkRateLimit({ ...base, limiter: refusing })).toBe("limited");
  });

  it("general API: a failing limit() lets the call through and reports it", async () => {
    const onProblem = vi.fn();
    expect(await checkRateLimit({ limiter: failing, key: "k", failClosed: false, dev: false, onProblem })).toBe("allow");
    expect(onProblem).toHaveBeenCalledWith("failed", expect.any(Error));
  });

  it("general API: a missing binding lets the call through and reports it", async () => {
    const onProblem = vi.fn();
    expect(await checkRateLimit({ limiter: undefined, key: "k", failClosed: false, dev: false, onProblem })).toBe("allow");
    expect(onProblem).toHaveBeenCalledWith("missing");
  });

  it("auth routes: a missing binding refuses", async () => {
    expect(await checkRateLimit({ limiter: undefined, key: "k", failClosed: true, dev: false, onProblem: () => {} })).toBe("unavailable");
  });

  it("auth routes: a failing limit() refuses", async () => {
    expect(await checkRateLimit({ limiter: failing, key: "k", failClosed: true, dev: false, onProblem: () => {} })).toBe("unavailable");
  });

  it("under nuxt dev there are no bindings and nothing is refused", async () => {
    const onProblem = vi.fn();
    expect(await checkRateLimit({ limiter: undefined, key: "k", failClosed: true, dev: true, onProblem })).toBe("allow");
    expect(onProblem).not.toHaveBeenCalled();
  });

  it("passes the key to the binding", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    await checkRateLimit({ limiter: { limit }, key: "auth:ip:1.2.3.4", failClosed: true, dev: false, onProblem: () => {} });
    expect(limit).toHaveBeenCalledWith({ key: "auth:ip:1.2.3.4" });
  });
});

describe("cleanPath", () => {
  it.each([
    ["/api/auth/sign-in/email", "/api/auth/sign-in/email"],
    ["/api/auth/sign-in/email/", "/api/auth/sign-in/email"],
    ["/api/auth//sign-in//email", "/api/auth/sign-in/email"],
    ["/api/auth/sign-in/email?x=1", "/api/auth/sign-in/email"],
    ["/", "/"],
  ])("%s -> %s", (input, expected) => {
    expect(cleanPath(input)).toBe(expected);
    expect(STRICT_AUTH_PATHS.has(cleanPath(input))).toBe(expected.startsWith("/api/auth/sign-in"));
  });
});

describe("rateLimitRules", () => {
  const base = { method: "POST", ip: "203.0.113.5" };

  it("API calls count against the general limit, by user when signed in, else by client IP", () => {
    expect(rateLimitRules({ ...base, path: "/rpc/quiz/get", userId: "u1" })).toEqual([
      { binding: "RATE_LIMIT_RPC", key: "rpc:user:u1", failClosed: false },
    ]);
    expect(rateLimitRules({ ...base, path: "/rpc/quiz/get", userId: null })).toEqual([
      { binding: "RATE_LIMIT_RPC", key: "rpc:ip:203.0.113.5", failClosed: false },
    ]);
  });

  it("a learner's quiz submit also counts against the quiz limit, keyed by that learner", () => {
    expect(QUIZ_SUBMIT_PATH).toBe("/rpc/quiz/submit");
    // Spellings the RPC router still sends to quiz.submit (one extra slash, a trailing slash, a query) count too.
    for (const path of ["/rpc/quiz/submit", "/rpc//quiz/submit", "/rpc/quiz/submit/", "/rpc/quiz/submit?x=1"]) {
      expect(rateLimitRules({ ...base, path, userId: "u1" })).toEqual([
        { binding: "RATE_LIMIT_RPC", key: "rpc:user:u1", failClosed: false },
        { binding: "RATE_LIMIT_QUIZ", key: "quiz:user:u1", failClosed: false },
      ]);
    }
    // Learners are counted apart.
    expect(rateLimitRules({ ...base, path: QUIZ_SUBMIT_PATH, userId: "u2" })[1]?.key).toBe("quiz:user:u2");
  });

  it("a visitor's quiz submit counts only against the general limit (the procedure refuses it with 401)", () => {
    expect(rateLimitRules({ ...base, path: QUIZ_SUBMIT_PATH, userId: null }).map((rule) => rule.binding)).toEqual(["RATE_LIMIT_RPC"]);
  });

  it("password and email auth endpoints use the strict limit by client IP; other paths none", () => {
    expect(rateLimitRules({ ...base, path: "/api/auth/sign-in/email/", userId: null })).toEqual([
      { binding: "RATE_LIMIT_AUTH", key: "auth:ip:203.0.113.5", failClosed: true },
    ]);
    expect(rateLimitRules({ ...base, method: "GET", path: "/api/auth/sign-in/email", userId: null })).toEqual([]);
    expect(rateLimitRules({ ...base, method: "GET", path: "/courses", userId: null })).toEqual([]);
  });
});
