import { describe, expect, it } from "vitest";
import { CHECK_MAX_BYTES, declaredTooLarge, readCheckRequest } from "#server/features/lesson-format";

const encode = (text: string) => new TextEncoder().encode(text);

describe("readCheckRequest", () => {
  it("reads JSON { file } and a text/markdown or text/plain body", () => {
    expect(readCheckRequest({ contentType: "application/json; charset=utf-8", bytes: encode('{"file":"---\\nx"}') }))
      .toEqual({ ok: true, text: "---\nx" });
    for (const contentType of ["text/markdown", "text/x-markdown", "text/plain;charset=UTF-8"]) {
      expect(readCheckRequest({ contentType, bytes: encode("## ខ្មែរ\n") }), contentType).toEqual({ ok: true, text: "## ខ្មែរ\n" });
    }
  });

  it("refuses other content types, bad JSON, extra or missing keys and bytes that aren't UTF-8", () => {
    expect(readCheckRequest({ contentType: "multipart/form-data", bytes: encode("x") })).toMatchObject({ ok: false, status: 415 });
    expect(readCheckRequest({ contentType: undefined, bytes: encode("x") })).toMatchObject({ ok: false, status: 415 });
    for (const body of ["{", '{"file":1}', '{"text":"x"}', '{"file":"x","lessonId":"y"}', '"x"', "null"]) {
      expect(readCheckRequest({ contentType: "application/json", bytes: encode(body) }), body).toMatchObject({ ok: false, status: 400, code: "VALIDATION_FAILED" });
    }
    expect(readCheckRequest({ contentType: "text/markdown", bytes: new Uint8Array([0xff, 0xfe, 0x41]) })).toMatchObject({ ok: false, status: 400 });
  });
});

describe("declaredTooLarge", () => {
  it("refuses a declared length over 256 KB, and leaves a missing or odd one to the reader", () => {
    expect(declaredTooLarge(String(CHECK_MAX_BYTES))).toBe(false);
    expect(declaredTooLarge(String(CHECK_MAX_BYTES + 1))).toBe(true);
    for (const value of [undefined, null, "", "abc", "-1"]) expect(declaredTooLarge(value), String(value)).toBe(false);
  });
});
