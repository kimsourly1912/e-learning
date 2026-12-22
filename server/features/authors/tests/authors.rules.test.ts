import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { bioSchema, decisionReasonSchema, publicNameSchema, sampleUrlSchema, teachesSchema } from "#shared/authors";
import { applicationState, REAPPLY_WAIT_MS, reapplyAt } from "#server/features/authors/authors.rules";
import { isPublicNameBanned } from "#server/features/profiles";

const parse = (schema: v.GenericSchema<string, string>, value: string) => {
  const result = v.safeParse(schema, value);
  return result.success ? result.output : null;
};

describe("the wait after a rejection", () => {
  it("is 30 days from the decision, and over at the exact moment", () => {
    expect(REAPPLY_WAIT_MS).toBe(30 * 86_400_000);
    expect(reapplyAt({ rejectedAt: null, now: 5 })).toBeNull();
    expect(reapplyAt({ rejectedAt: 1000, now: 1000 + REAPPLY_WAIT_MS - 1 })).toBe(1000 + REAPPLY_WAIT_MS);
    expect(reapplyAt({ rejectedAt: 1000, now: 1000 + REAPPLY_WAIT_MS })).toBeNull();
  });

  it("the header knows pending and rejected; the rest is none", () => {
    expect([null, "pending", "rejected", "approved", "withdrawn"].map((status) => applicationState(status as never))).toEqual(["none", "pending", "rejected", "none", "none"]);
  });
});

describe("public name", () => {
  it("takes 2 to 50 characters in any script, in one clean line", () => {
    expect(parse(publicNameSchema, "  Dara \n Sok ")).toBe("Dara Sok");
    expect(parse(publicNameSchema, "សុខ ដារ៉ា")).toBe("សុខ ដារ៉ា");
    expect(parse(publicNameSchema, "ab")).toBe("ab");
    expect(parse(publicNameSchema, "a".repeat(50))).toHaveLength(50);
    for (const bad of ["a", "a".repeat(51), "   ", "12", "--", "🙂", "🙂🙂"]) expect(parse(publicNameSchema, bad), bad).toBeNull();
  });

  it("drops invisible and control characters, which could hide or reorder text", () => {
    expect(parse(publicNameSchema, "Da\u202Era\u200B So\u0000k")).toBe("Dara Sok");
    expect(parse(publicNameSchema, "a\u200B\u200B")).toBeNull();
  });

  it("uses the nickname word lists, also through spaces, accents and digits", () => {
    for (const bad of ["Fuck You", "f u c k", "Big Shit", "Sh1t Head", "Pórn", "Admin", "ADMIN 7", "Support", "The.Nazi"]) expect(isPublicNameBanned(bad), bad).toBe(true);
    for (const fine of ["Dara Sok", "Siriporn K.", "Therapist Ann", "Yoshito", "សុខ ដារ៉ា", "Admin Learning School", "O'Neil-Smith"]) expect(isPublicNameBanned(fine), fine).toBe(false);
  });
});

describe("the longer texts and the link", () => {
  it("keeps line breaks, drops control characters and holds the limits", () => {
    expect(parse(teachesSchema, " SQL\r\nand\u0000 Git ")).toBe("SQL\nand Git");
    for (const schema of [teachesSchema, decisionReasonSchema]) {
      expect(parse(schema, "x".repeat(500))).toHaveLength(500);
      expect(parse(schema, "x".repeat(501))).toBeNull();
      expect(parse(schema, " \n ")).toBeNull();
    }
    expect(parse(bioSchema, "")).toBe("");
    expect(parse(bioSchema, "x".repeat(501))).toBeNull();
  });

  it("takes an https link up to 300 characters only", () => {
    expect(parse(sampleUrlSchema, " https://example.com/a?b=1 ")).toBe("https://example.com/a?b=1");
    expect(parse(sampleUrlSchema, `https://example.com/${"a".repeat(280)}`)).toHaveLength(300);
    for (const bad of ["", "http://example.com", "javascript:alert(1)", "HTTPS://example.com", "https://", "https://a b.com", "example.com", `https://example.com/${"a".repeat(281)}`]) {
      expect(parse(sampleUrlSchema, bad), bad).toBeNull();
    }
  });
});
