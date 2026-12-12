import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import { CERTIFICATE_NAME_LETTERS } from "../../../shared/profiles";

// The certificate name allows Latin letters only for v1 (owner's decision, Dec 12, 2026; decision 0028) because the
// certificate font draws nothing else, and pdf-lib draws blank boxes instead of failing. This keeps the allowed list
// and the font in step: every letter a name may hold has a glyph in both Lora weights. M11 moves the PDF code into
// the app; this test moves with it.

const require = createRequire(import.meta.url);

/** Every code point of a regex character class body like "A-Za-zÀ-Ö". */
function codePointsOf(classBody: string) {
  const chars = [...classBody];
  const points: number[] = [];
  for (let index = 0; index < chars.length; index += 1) {
    const start = chars[index]!.codePointAt(0)!;
    if (chars[index + 1] === "-" && index + 2 < chars.length) {
      const end = chars[index + 2]!.codePointAt(0)!;
      for (let point = start; point <= end; point += 1) points.push(point);
      index += 2;
    } else {
      points.push(start);
    }
  }
  return points;
}

describe("certificate name letters", () => {
  const allowed = [...codePointsOf(CERTIFICATE_NAME_LETTERS), " ", "'", "-"].map((point) => (typeof point === "number" ? point : point.codePointAt(0)!));

  it.each(["400Regular/Lora_400Regular.ttf", "700Bold/Lora_700Bold.ttf"])("all have a glyph in Lora %s", async (file) => {
    const font = fontkit.create(await readFile(require.resolve(`@expo-google-fonts/lora/${file}`)));
    const missing = allowed.filter((point) => !font.hasGlyphForCodePoint(point)).map((point) => point.toString(16));
    expect(missing).toEqual([]);
    expect(allowed.length).toBe(244);
  });
});
