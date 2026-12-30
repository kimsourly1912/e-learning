import { describe, expect, it } from "vitest";
import { COURSE_CHECK_MAX_BYTES, CHECK_MAX_BYTES } from "#server/features/lesson-format";
import { bodySizeRefusal, MAX_SMALL_BODY_BYTES } from "#server/utils/body-size";
import { MAX_JSON_BODY_BYTES, MAX_UPLOAD_BODY_BYTES } from "#server/utils/request-body";

const JSON_TYPE = "application/json";
const base = { method: "POST", path: "/api/auth/sign-in/email", contentType: JSON_TYPE, contentLength: "2", hasBody: true };

describe("bodySizeRefusal", () => {
  it.each([
    { path: "/api/auth/sign-in/email", contentType: JSON_TYPE, max: 16 * 1024 },
    { path: "/api//auth/an-endpoint-added-later/", contentType: "multipart/form-data; boundary=x", max: 16 * 1024 },
    { path: "/rpc/lesson/save", contentType: JSON_TYPE, max: MAX_JSON_BODY_BYTES },
    { path: "/rpc//lesson/save", contentType: null, max: MAX_JSON_BODY_BYTES },
    { path: "/rpc/course/uploadCover", contentType: " Multipart/Form-Data; boundary=x", max: MAX_UPLOAD_BODY_BYTES },
    { path: "/api/v1/courses/import", contentType: JSON_TYPE, max: COURSE_CHECK_MAX_BYTES },
    { path: "/api/v1/courses/replace", contentType: "application/zip", max: COURSE_CHECK_MAX_BYTES },
    { path: "/api/v1/courses/upload", contentType: JSON_TYPE, max: COURSE_CHECK_MAX_BYTES },
    { path: "/api/course-format/v1/check/", contentType: "application/zip", max: COURSE_CHECK_MAX_BYTES },
    { path: "/api/lesson-format/v1/check", contentType: "text/markdown", max: CHECK_MAX_BYTES },
    { path: "/api/v1/device/token", contentType: JSON_TYPE, max: MAX_SMALL_BODY_BYTES },
    { path: "/", contentType: null, max: MAX_SMALL_BODY_BYTES },
    { path: "/rpc-not", contentType: "multipart/form-data", max: MAX_SMALL_BODY_BYTES },
  ])("$path ($contentType): $max bytes pass, one more is 413", ({ path, contentType, max }) => {
    expect(bodySizeRefusal({ ...base, path, contentType, contentLength: String(max) })).toBeNull();
    expect(bodySizeRefusal({ ...base, path, contentType, contentLength: String(max + 1) })).toMatchObject({ status: 413, code: "PAYLOAD_TOO_LARGE" });
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "post"])("%s with a body needs a whole number as its Content-Length", (method) => {
    for (const contentLength of [null, "", "-1", "1.5", "0x10", "12, 12", "1e3"]) {
      expect(bodySizeRefusal({ ...base, method, contentLength }), String(contentLength)).toMatchObject({ status: 411, code: "LENGTH_REQUIRED" });
    }
    expect(bodySizeRefusal({ ...base, method, contentLength: "9".repeat(400) })).toMatchObject({ status: 413 });
  });

  it("a request without a body needs no length, and GET and HEAD are left alone", () => {
    expect(bodySizeRefusal({ ...base, contentLength: null, hasBody: false })).toBeNull();
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      expect(bodySizeRefusal({ ...base, method, contentLength: null, hasBody: false }), method).toBeNull();
      expect(bodySizeRefusal({ ...base, method, contentLength: "99999999" }), method).toBeNull();
    }
  });
});
