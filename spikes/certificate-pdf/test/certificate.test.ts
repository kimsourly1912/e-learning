import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { buildCertificatePdf, verifyUrl } from "../src/certificate";

const require = createRequire(import.meta.url);

async function loadFonts() {
  const [regular, bold] = await Promise.all([
    readFile(require.resolve("@expo-google-fonts/lora/400Regular/Lora_400Regular.ttf")),
    readFile(require.resolve("@expo-google-fonts/lora/700Bold/Lora_700Bold.ttf")),
  ]);
  return { regular, bold };
}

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
    expect(verifyUrl("https://example.com", "abc123")).toBe("https://example.com/verify/abc123");
  });
});
