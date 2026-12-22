import { COURSE_IMPORT_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";
import { describe, expect, it } from "vitest";
import { isAllowedOrigin } from "#server/utils/origin";
import { COURSE_UPLOAD_API_PATH, DEVICE_CODE_API_PATH, DEVICE_TOKEN_API_PATH } from "#shared/device-grants";
import { COURSE_FORMAT_CHECK_PATH } from "#shared/documents/course-file";
import { LESSON_FORMAT_CHECK_PATH } from "#shared/documents/lesson-file";

const host = "staging.learn.angder.app";
const path = "/rpc/profile/update";

describe("isAllowedOrigin", () => {
  it("lets reads through from anywhere", () => {
    expect(isAllowedOrigin({ method: "GET", origin: "https://evil.example", host, path })).toBe(true);
    expect(isAllowedOrigin({ method: "HEAD", origin: undefined, host, path })).toBe(true);
  });

  it("allows a write from the same host", () => {
    expect(isAllowedOrigin({ method: "POST", origin: `https://${host}`, host, path })).toBe(true);
    expect(isAllowedOrigin({ method: "post", origin: "http://localhost:8787", host: "localhost:8787", path })).toBe(true);
  });

  it("refuses a write from another site", () => {
    expect(isAllowedOrigin({ method: "POST", origin: "https://evil.example", host, path })).toBe(false);
    expect(isAllowedOrigin({ method: "DELETE", origin: "https://learn.angder.app", host, path })).toBe(false);
    // A look-alike suffix is still another host.
    expect(isAllowedOrigin({ method: "PUT", origin: `https://${host}.evil.example`, host, path })).toBe(false);
  });

  it("refuses a write with no origin, a null origin or a broken one", () => {
    expect(isAllowedOrigin({ method: "POST", origin: undefined, host, path })).toBe(false);
    expect(isAllowedOrigin({ method: "PATCH", origin: "null", host, path })).toBe(false);
    expect(isAllowedOrigin({ method: "POST", origin: "not a url", host, path })).toBe(false);
  });

  it("lets a POST to the public lesson format check through with any Origin or none, on its exact path only", () => {
    for (const origin of [undefined, "null", "https://evil.example", `https://${host}`]) {
      expect(isAllowedOrigin({ method: "POST", origin, host, path: LESSON_FORMAT_CHECK_PATH }), origin).toBe(true);
      expect(isAllowedOrigin({ method: "POST", origin, host, path: `${LESSON_FORMAT_CHECK_PATH}?x=1` }), origin).toBe(true);
    }
    // Other methods, variants of the path and other paths keep the guard.
    for (const [method, other] of [
      ["PUT", LESSON_FORMAT_CHECK_PATH],
      ["DELETE", LESSON_FORMAT_CHECK_PATH],
      ["POST", `${LESSON_FORMAT_CHECK_PATH}/`],
      ["POST", "/api//lesson-format/v1/check"],
      ["POST", "/api/lesson-format/v1/check2"],
      ["POST", "/api/lesson-format/v2/check"],
      ["POST", "/rpc/lesson/update"],
      ["POST", "/api/auth/sign-in/email"],
    ] as const) {
      expect(isAllowedOrigin({ method, origin: undefined, host, path: other }), `${method} ${other}`).toBe(false);
    }
  });

  it("lets a POST to the public course format check through with any Origin or none, on its exact path only (M19)", () => {
    for (const origin of [undefined, "https://evil.example"]) {
      expect(isAllowedOrigin({ method: "POST", origin, host, path: COURSE_FORMAT_CHECK_PATH }), origin).toBe(true);
    }
    for (const [method, other] of [
      ["PUT", COURSE_FORMAT_CHECK_PATH],
      ["POST", `${COURSE_FORMAT_CHECK_PATH}/`],
      ["POST", "/api/course-format/v2/check"],
      ["POST", "/rpc/course/import"],
    ] as const) {
      expect(isAllowedOrigin({ method, origin: undefined, host, path: other }), `${method} ${other}`).toBe(false);
    }
  });

  it("lets a POST to the course import API through with any Origin or none, on its two exact paths only (M22)", () => {
    for (const path of [COURSE_IMPORT_API_PATH, COURSE_REPLACE_API_PATH, `${COURSE_REPLACE_API_PATH}?courseId=x&expectedVersion=1`]) {
      for (const origin of [undefined, "https://evil.example"]) {
        expect(isAllowedOrigin({ method: "POST", origin, host, path }), `${path} ${origin}`).toBe(true);
      }
    }
    for (const [method, other] of [
      ["PUT", COURSE_IMPORT_API_PATH],
      ["DELETE", COURSE_REPLACE_API_PATH],
      ["POST", `${COURSE_IMPORT_API_PATH}/`],
      ["POST", "/api/v1/courses/publish"],
      ["POST", "/api/v1/courses/delete"],
      ["POST", "/api/v1/courses"],
      ["POST", "/api/v2/courses/import"],
      ["POST", "/rpc/course/replaceFromFile"],
      ["POST", "/rpc/apiKey/create"],
    ] as const) {
      expect(isAllowedOrigin({ method, origin: undefined, host, path: other }), `${method} ${other}`).toBe(false);
    }
  });

  it("lets a POST to the three device routes through with any Origin or none, on their exact paths only (M26)", () => {
    for (const path of [DEVICE_CODE_API_PATH, DEVICE_TOKEN_API_PATH, COURSE_UPLOAD_API_PATH]) {
      for (const origin of [undefined, "https://evil.example"]) {
        expect(isAllowedOrigin({ method: "POST", origin, host, path }), `${path} ${origin}`).toBe(true);
      }
      for (const other of [`${path}/`, `${path}/x`, path.toUpperCase(), path.replace("/v1/", "//v1/")]) {
        expect(isAllowedOrigin({ method: "POST", origin: undefined, host, path: other }), other).toBe(false);
      }
      expect(isAllowedOrigin({ method: "DELETE", origin: undefined, host, path })).toBe(false);
    }
    // Allowing a code needs this site's Origin like every other call of the app.
    for (const path of ["/rpc/deviceGrant/approve", "/rpc/deviceGrant/deny", "/api/v1/device/approve"]) {
      expect(isAllowedOrigin({ method: "POST", origin: "https://evil.example", host, path }), path).toBe(false);
    }
  });
});
