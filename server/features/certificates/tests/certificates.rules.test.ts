import { describe, expect, it } from "vitest";
import { certificateIdFromCacheKey, issuedOnLabel, pdfCacheKey, pdfFileName } from "#server/features/certificates/certificates.rules";

describe("pdfCacheKey", () => {
  it("is certificates/<id>.pdf (data-model.md)", () => {
    expect(pdfCacheKey("7GqLx2VbN9pRtY4kWm3sZa")).toBe("certificates/7GqLx2VbN9pRtY4kWm3sZa.pdf");
  });
});

describe("issuedOnLabel", () => {
  it("prints the Cambodia date, not the UTC one", () => {
    // 11 Dec 2026 17:30 UTC is 12 Dec 00:30 in Cambodia.
    expect(issuedOnLabel(Date.parse("2026-12-11T17:30:00Z"))).toBe("12 December 2026");
    expect(issuedOnLabel(Date.parse("2026-12-11T16:59:59Z"))).toBe("11 December 2026");
  });

  it("names every month", () => {
    expect(issuedOnLabel(Date.parse("2027-01-05T03:00:00Z"))).toBe("5 January 2027");
    expect(issuedOnLabel(Date.parse("2027-09-30T03:00:00Z"))).toBe("30 September 2027");
  });
});

describe("pdfFileName", () => {
  it("holds the id only, never a name or a course", () => {
    expect(pdfFileName("abc")).toBe("certificate-abc.pdf");
  });
});

describe("certificateIdFromCacheKey", () => {
  it("reads the id back from a cache key, and nothing from other keys", () => {
    expect(certificateIdFromCacheKey(pdfCacheKey("7GqLx2VbN9pRtY4kWm3sZa"))).toBe("7GqLx2VbN9pRtY4kWm3sZa");
    expect(certificateIdFromCacheKey("certificates/notes.txt")).toBeNull();
    expect(certificateIdFromCacheKey("certificates/a/b.pdf")).toBeNull();
    expect(certificateIdFromCacheKey("covers/7GqLx2VbN9pRtY4kWm3sZa.pdf")).toBeNull();
  });
});
