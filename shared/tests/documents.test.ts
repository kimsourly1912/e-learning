import { describe, expect, it } from "vitest";
import { isAllowedLinkHref } from "#shared/documents";

describe("isAllowedLinkHref", () => {
  it("allows http, https, mailto, site paths under /courses/ and #slug anchors only", () => {
    for (const href of ["https://a.example/x", "http://a.example", "mailto:a@example.com", "/courses/web", "/courses/web/lesson?x=1", "#top", "#select-basics", "#step-2"]) {
      expect(isAllowedLinkHref(href), href).toBe(true);
    }
    for (const href of [" https://a.example", "javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd",
      "ftp://a.example", "//evil.example", "/\\evil.example", "/admin", "/courses/../admin", "/courses//evil.example", "#", "#Top", "#a b", "#-a", "#a--b", "#a_b", "#a/b", "#javascript:alert(1)", `#${"a".repeat(101)}`, "relative", "", "x".repeat(2001)]) {
      expect(isAllowedLinkHref(href), href).toBe(false);
    }
  });
});
