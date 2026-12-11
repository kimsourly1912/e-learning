import { describe, expect, it } from "vitest";
import { safeReturnPath } from "#shared/utils/return-path";

describe("safeReturnPath", () => {
  it.each(["/", "/courses/intro", "/courses/intro?lesson=3#quiz", "/settings"])("keeps the same-site path %s", (path) => {
    expect(safeReturnPath(path)).toBe(path);
  });

  it.each([
    "https://evil.example/",
    "//evil.example/path",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/%0a/x\n",
    "javascript:alert(1)",
    "evil.example",
    "",
    undefined,
    42,
    "/".padEnd(2001, "a"),
  ])("refuses %j", (value) => {
    expect(safeReturnPath(value)).toBe("/");
  });
});
