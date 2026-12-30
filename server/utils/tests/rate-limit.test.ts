import { describe, expect, it, vi } from "vitest";
import { cleanPath } from "#server/utils/path";
import { APPLICATION_SUBMIT_PATH, checkAccountSignIn, checkRateLimit, EXAM_SAVE_ANSWER_PATH, QUIZ_SUBMIT_PATH, rateLimitRules, COURSE_REPORT_CREATE_PATH, REPORT_CREATE_PATH, STRICT_AUTH_PATHS } from "#server/utils/rate-limit";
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

describe("checkAccountSignIn", () => {
  it("counts by the email's hash, and refuses when the limiter is missing or fails", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const options = { emailHash: "abc123", dev: false, onProblem: () => {} };
    expect(await checkAccountSignIn({ ...options, limiter: { limit } })).toBe("allow");
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: "account:email:abc123" });
    expect(await checkAccountSignIn({ ...options, limiter: refusing })).toBe("limited");
    expect(await checkAccountSignIn({ ...options, limiter: undefined })).toBe("unavailable");
    expect(await checkAccountSignIn({ ...options, limiter: failing })).toBe("unavailable");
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

  it("a learner's exam answer save also counts against the exam limit, keyed by that learner and not by IP", () => {
    expect(EXAM_SAVE_ANSWER_PATH).toBe("/rpc/exam/saveAnswer");
    for (const path of ["/rpc/exam/saveAnswer", "/rpc//exam/saveAnswer", "/rpc/exam/saveAnswer/", "/rpc/exam/saveAnswer?x=1"]) {
      expect(rateLimitRules({ ...base, path, userId: "u1" })).toEqual([
        { binding: "RATE_LIMIT_RPC", key: "rpc:user:u1", failClosed: false },
        { binding: "RATE_LIMIT_EXAM", key: "exam:user:u1", failClosed: false },
      ]);
    }
    // Two learners behind one IP are counted apart, so a classroom sharing an address does not share a limit.
    const first = rateLimitRules({ ...base, path: EXAM_SAVE_ANSWER_PATH, userId: "u1" });
    const second = rateLimitRules({ ...base, path: EXAM_SAVE_ANSWER_PATH, userId: "u2" });
    expect(first[1]?.key).not.toBe(second[1]?.key);
    expect(JSON.stringify([first, second])).not.toContain(base.ip);
  });

  it("the other exam calls and a visitor's save do not use the exam limit", () => {
    for (const path of ["/rpc/exam/get", "/rpc/exam/start", "/rpc/exam/submit"]) {
      expect(rateLimitRules({ ...base, path, userId: "u1" }).map((rule) => rule.binding)).toEqual(["RATE_LIMIT_RPC"]);
    }
    expect(rateLimitRules({ ...base, path: EXAM_SAVE_ANSWER_PATH, userId: null }).map((rule) => rule.binding)).toEqual(["RATE_LIMIT_RPC"]);
  });

  it("an author application counts per IP, signed in or not, and is refused when the limiter is missing (M27)", () => {
    expect(APPLICATION_SUBMIT_PATH).toBe("/rpc/authorApplication/submit");
    for (const path of ["/rpc/authorApplication/submit", "/rpc//authorApplication/submit", "/rpc/authorApplication/submit/"]) {
      for (const userId of ["u1", null]) {
        expect(rateLimitRules({ ...base, path, userId })).toContainEqual({ binding: "RATE_LIMIT_APPLY", key: `apply:ip:${base.ip}`, failClosed: true });
      }
    }
    expect(rateLimitRules({ ...base, path: "/rpc/authorApplication/mine", userId: "u1" }).map((rule) => rule.binding)).toEqual(["RATE_LIMIT_RPC"]);
  });

  it("a learner's nickname report also counts against the report limit, keyed by that learner; a visitor's does not", () => {
    expect([REPORT_CREATE_PATH, COURSE_REPORT_CREATE_PATH]).toEqual(["/rpc/report/create", "/rpc/courseReport/create"]);
    for (const path of ["/rpc/report/create", "/rpc//report/create", "/rpc/report/create/", COURSE_REPORT_CREATE_PATH]) {
      expect(rateLimitRules({ ...base, path, userId: "u1" })).toEqual([
        { binding: "RATE_LIMIT_RPC", key: "rpc:user:u1", failClosed: false },
        { binding: "RATE_LIMIT_REPORT", key: "report:user:u1", failClosed: false },
      ]);
    }
    expect(rateLimitRules({ ...base, path: REPORT_CREATE_PATH, userId: null }).map((rule) => rule.binding)).toEqual(["RATE_LIMIT_RPC"]);
    expect(rateLimitRules({ ...base, path: "/rpc/report/resolve", userId: "u1" }).map((rule) => rule.binding)).toEqual(["RATE_LIMIT_RPC"]);
  });

  it("every other auth POST has the default limit by client IP, failing closed, whatever its name or slashes", () => {
    const rule = { binding: "RATE_LIMIT_AUTH_OTHER", key: "auth-other:ip:203.0.113.5", failClosed: true };
    const paths = ["/api/auth/sign-in/social", "/api/auth/an-endpoint-added-later", "/api//auth/sign-in//social/", "//api/auth/sign-in/social?x=1", "/api/auth/sign-out/all"];
    for (const path of paths) expect(rateLimitRules({ ...base, path, userId: null }), path).toEqual([rule]);
    expect(rateLimitRules({ ...base, method: "GET", path: "/api/auth/get-session", userId: null })).toEqual([]);
  });

  it("signing out has no limit, so others on the same IP can't stop it", () => {
    for (const path of ["/api/auth/sign-out", "/api/auth//sign-out/"]) expect(rateLimitRules({ ...base, path, userId: null }), path).toEqual([]);
  });

  it("password and email auth endpoints use the strict limit by client IP; other paths none", () => {
    expect(rateLimitRules({ ...base, path: "/api/auth/sign-in/email/", userId: null })).toEqual([
      { binding: "RATE_LIMIT_AUTH", key: "auth:ip:203.0.113.5", failClosed: true },
    ]);
    expect(rateLimitRules({ ...base, method: "GET", path: "/api/auth/sign-in/email", userId: null })).toEqual([]);
    expect(rateLimitRules({ ...base, method: "GET", path: "/courses", userId: null })).toEqual([]);
  });

  it("the public lesson format check counts against its own limit by client IP, failing closed, signed in or not", () => {
    const rule = { binding: "RATE_LIMIT_FORMAT", key: "format:ip:203.0.113.5", failClosed: true };
    expect(rateLimitRules({ ...base, path: "/api/lesson-format/v1/check", userId: null })).toEqual([rule]);
    expect(rateLimitRules({ ...base, path: "/api//lesson-format/v1/check/?x=1", userId: "user-1" })).toEqual([rule]);
    expect(rateLimitRules({ ...base, method: "GET", path: "/api/lesson-format/v1/check", userId: null })).toEqual([]);
  });

  it("the public course format check counts against its own, tighter limit by client IP, failing closed (M19)", () => {
    const rule = { binding: "RATE_LIMIT_COURSE_FORMAT", key: "course-format:ip:203.0.113.5", failClosed: true };
    expect(rateLimitRules({ ...base, path: "/api/course-format/v1/check", userId: null })).toEqual([rule]);
    expect(rateLimitRules({ ...base, path: "/api//course-format/v1/check/?x=1", userId: "user-1" })).toEqual([rule]);
    expect(rateLimitRules({ ...base, method: "GET", path: "/api/course-format/v1/check", userId: null })).toEqual([]);
  });

  it("the course API counts list, import and replace together against RATE_LIMIT_API by client IP, failing closed, before any key (M22)", () => {
    const rule = { binding: "RATE_LIMIT_API", key: "api:ip:203.0.113.5", failClosed: true };
    expect(rateLimitRules({ ...base, path: "/api/v1/courses/import", userId: null })).toEqual([rule]);
    expect(rateLimitRules({ ...base, path: "/api/v1/courses/replace?courseId=x&expectedVersion=2", userId: null })).toEqual([rule]);
    expect(rateLimitRules({ ...base, path: "/api//v1/courses/import/", userId: "user-1" })).toEqual([rule]);
    expect(rateLimitRules({ ...base, method: "GET", path: "/api/v1/courses/import", userId: null })).toEqual([]);
    for (const path of ["/api/v1/courses", "/api/v1/courses?after=x", "/api//v1/courses/"]) {
      expect(rateLimitRules({ ...base, method: "GET", path, userId: null }), path).toEqual([rule]);
    }
  });

  it("the course import API: over the limit is 429, a missing binding is 503 (fails closed) (M22)", async () => {
    const [rule] = rateLimitRules({ ...base, path: "/api/v1/courses/import", userId: null });
    const refusing = { limit: async () => ({ success: false }) };
    const options = { key: rule!.key, failClosed: rule!.failClosed, dev: false, onProblem: () => {} };
    expect(await checkRateLimit({ ...options, limiter: refusing })).toBe("limited");
    expect(await checkRateLimit({ ...options, limiter: undefined })).toBe("unavailable");
  });

  it("the device flow's routes: codes 5 a minute per IP, polls their own count, uploads the API's; all fail closed (M26)", () => {
    const code = { binding: "RATE_LIMIT_DEVICE", key: "device-code:ip:203.0.113.5", failClosed: true };
    const poll = { binding: "RATE_LIMIT_RPC", key: "device-token:ip:203.0.113.5", failClosed: true };
    const upload = { binding: "RATE_LIMIT_API", key: "api:ip:203.0.113.5", failClosed: true };
    for (const [path, rule] of [["device/code", code], ["device/token", poll], ["courses/upload", upload]] as const) {
      for (const spelling of [`/api/v1/${path}`, `/api//v1/${path}/`, `/api/v1/${path}?x=1`]) {
        expect(rateLimitRules({ ...base, path: spelling, userId: null }), spelling).toEqual([rule]);
      }
    }
  });

  it("the Allow page's calls count per user, together, and are refused when the limiter is missing (M26)", () => {
    for (const path of ["/rpc/deviceGrant/lookup", "/rpc//deviceGrant/approve", "/rpc/deviceGrant/deny/"]) {
      expect(rateLimitRules({ ...base, path, userId: "u1" })).toEqual([
        { binding: "RATE_LIMIT_RPC", key: "rpc:user:u1", failClosed: false },
        { binding: "RATE_LIMIT_DEVICE_APPROVE", key: "device-approve:user:u1", failClosed: true },
      ]);
      // A visitor is refused by the policy (401).
      expect(rateLimitRules({ ...base, path, userId: null }).map((rule) => rule.binding)).toEqual(["RATE_LIMIT_RPC"]);
    }
  });

  it("every per-IP limit counts an IPv6 client by its /64 network", () => {
    const paths = [
      "/rpc/quiz/get", APPLICATION_SUBMIT_PATH, "/api/auth/sign-in/email", "/api/auth/sign-in/social", "/api/lesson-format/v1/check", "/api/course-format/v1/check",
      "/api/v1/courses/import", "/api/v1/courses/upload", "/api/v1/device/code", "/api/v1/device/token",
    ];
    for (const path of paths) {
      const keys = (ip: string) => rateLimitRules({ method: "POST", path, ip, userId: null }).map((rule) => rule.key);
      expect(keys("2001:db8:1:2::1").at(-1), path).toMatch(/:ip:2001:db8:1:2::\/64$/);
      expect(keys("2001:db8:1:2:9:8:7:6")).toEqual(keys("2001:db8:1:2::1"));
      expect(keys("2001:db8:1:3::1")).not.toEqual(keys("2001:db8:1:2::1"));
    }
  });
});
