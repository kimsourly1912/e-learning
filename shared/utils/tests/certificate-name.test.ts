import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { certificateNameSchema, normalizeCertificateName } from "#shared/profiles";

// Latin letters only for v1 (owner's decision, Dec 12, 2026): the certificate font has no Khmer glyphs.

function parse(value: string) {
  const result = v.safeParse(certificateNameSchema, value);
  return result.success ? result.output : null;
}

describe("certificateNameSchema", () => {
  it("accepts Latin names with accents, spaces, hyphens and apostrophes, saved normalized", () => {
    expect(parse("Dara Sok")).toBe("Dara Sok");
    expect(parse("  Sok   Dara ")).toBe("Sok Dara");
    expect(parse("José O’Neil-Sok")).toBe("José O'Neil-Sok");
    expect(parse("Łukasz Żółć")).toBe("Łukasz Żółć");
    // An accent typed as a separate mark (NFD) is joined into one letter.
    expect(parse("José")).toBe("José");
  });

  it("refuses Khmer script, digits, other signs and a name with no letter", () => {
    for (const name of ["សុខ ដារា", "Dara សុខ", "Dara 2", "D. Sok", "Dara@Sok", "Dara 🙂", "ĸara", "Σοφία", "--- '", "", "   "]) {
      expect(parse(name), name).toBeNull();
    }
  });

  it("allows at most 100 characters", () => {
    expect(parse("a".repeat(100))).toBe("a".repeat(100));
    expect(parse("a".repeat(101))).toBeNull();
  });
});

describe("normalizeCertificateName", () => {
  it("turns curly apostrophes plain and collapses spaces", () => {
    expect(normalizeCertificateName(" O‘Brienʼs \t name ")).toBe("O'Brien's name");
  });
});
