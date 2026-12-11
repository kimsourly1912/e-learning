import { describe, expect, it, vi } from "vitest";
import { cleanPath } from "#server/utils/path";
import { checkRateLimit, STRICT_AUTH_PATHS } from "#server/utils/rate-limit";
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
