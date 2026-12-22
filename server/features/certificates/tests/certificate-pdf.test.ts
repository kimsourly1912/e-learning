import { describe, expect, it } from "vitest";
import { buildCertificatePdf, verifyUrl } from "#server/features/certificates/certificate-pdf";
import { loadTestFonts as loadFonts } from "#server/testing/fonts";

const data = {
  certificateId: "7GqLx2VbN9pRtY4kWm3sZa",
  fullName: "Sokha Chan",
  courseTitle: "Introduction to Web Development",
  issuedOn: "11 December 2026",
};

describe("buildCertificatePdf", () => {
  it("returns a PDF", async () => {
    const bytes = await buildCertificatePdf({ data, fonts: await loadFonts(), siteOrigin: "https://example.com" });
    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe("%PDF-");
  });

  it("gives the same bytes for the same certificate", async () => {
    const fonts = await loadFonts();
    const first = await buildCertificatePdf({ data, fonts, siteOrigin: "https://example.com" });
    const second = await buildCertificatePdf({ data, fonts, siteOrigin: "https://example.com" });
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });

  it("still builds when the name and course title are very long", async () => {
    const bytes = await buildCertificatePdf({
      data: { ...data, fullName: "A".repeat(120), courseTitle: "Long title ".repeat(20) },
      fonts: await loadFonts(),
      siteOrigin: "https://example.com",
    });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});

describe("verifyUrl", () => {
  it("links to the verify page for the id", () => {
    expect(verifyUrl({ siteOrigin: "https://example.com", certificateId: "abc123" })).toBe("https://example.com/verify/abc123");
  });
});
