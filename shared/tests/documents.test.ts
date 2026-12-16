import { describe, expect, it } from "vitest";
import { isAllowedLinkHref } from "#shared/documents";

describe("isAllowedLinkHref", () => {
  it("allows http, https, mailto and site paths under /courses/ only", () => {
    for (const href of ["https://a.example/x", "http://a.example", "mailto:a@example.com", "/courses/web", "/courses/web/lesson?x=1"]) {
      expect(isAllowedLinkHref(href), href).toBe(true);
    }
    for (const href of [" https://a.example", "javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd",
      "ftp://a.example", "//evil.example", "/\\evil.example", "/admin", "/courses/../admin", "/courses//evil.example", "#top", "relative", "", "x".repeat(2001)]) {
      expect(isAllowedLinkHref(href), href).toBe(false);
    }
  });
});
