import { readFileSync } from "node:fs";
import githubDark from "shiki/themes/github-dark.mjs";
import githubLight from "shiki/themes/github-light.mjs";
import { describe, expect, it } from "vitest";
import { CODE_THEMES } from "#shared/documents";

// Code must be readable (WCAG AA, 4.5:1): every colour of the two Shiki themes, as main.css shows it, on the code
// block's background and on a highlighted line. Backgrounds are read from main.css, Nuxt UI and Tailwind.

const THEMES = { light: githubLight, dark: githubDark } as const;
type Scheme = keyof typeof THEMES;

const css = readFileSync("app/assets/css/main.css", "utf8");
const nuxtUi = readFileSync("node_modules/@nuxt/ui/dist/runtime/index.css", "utf8");
const tailwind = readFileSync("node_modules/tailwindcss/theme.css", "utf8");

/** The colour replacements: a rule per theme and value, matching both spellings of the style. */
const OVERRIDE =
  /^(:root:not\(\.dark\)|\.dark) \.shiki-code span:is\(\[style\*="--shiki-(light|dark):(#[0-9a-f]{6})" i\], \[style\*="--shiki-\2: \3" i\]\) \{\n {2}color: (#[0-9a-f]{6});\n\}$/gm;

const overrides = [...css.matchAll(OVERRIDE)].map((match) => ({ scope: match[1]!, scheme: match[2] as Scheme, from: match[3]!, to: match[4]! }));

function themeColors(scheme: Scheme) {
  const theme = THEMES[scheme];
  const colors = [theme.colors?.["editor.foreground"], ...(theme.tokenColors ?? []).map((rule) => rule.settings.foreground)];
  return [...new Set(colors.filter((color) => color !== undefined).map((color) => color.toLowerCase()))];
}

function hexLuminance(hex: string) {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((digit) => digit + digit).join("")}` : hex;
  expect(full).toMatch(/^#[0-9a-f]{6}$/);
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(full.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

interface TokenOptions {
  scheme: Scheme;
  token: string;
}

/** The luminance of a Nuxt UI background token: white, or a Tailwind grey (for a grey, luminance is oklab L cubed). */
function backgroundLuminance(options: TokenOptions) {
  const { scheme, token } = options;
  const selector = scheme === "light" ? ".light,:host,:root{--ui-text-dimmed" : ".dark{--ui-text-dimmed";
  const start = nuxtUi.indexOf(selector);
  expect(start).toBeGreaterThanOrEqual(0);
  const value = new RegExp(`[{;]${token}:([^;}]+)`).exec(nuxtUi.slice(start))![1]!;
  if (value.startsWith("#")) return hexLuminance(value);
  const shade = /^var\(--ui-color-neutral-(\d+)\)$/.exec(value)![1]!;
  const lightness = new RegExp(`--color-neutral-${shade}: oklch\\(([\\d.]+)% 0 `).exec(tailwind)![1]!;
  return (Number(lightness) / 100) ** 3;
}

interface ContrastOptions {
  text: number;
  background: number;
}

/** The WCAG contrast of two luminances. */
function contrast(options: ContrastOptions) {
  const { text: a, background: b } = options;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const highlightToken = /\.shiki-code \.highlight \{[^}]*background-color: var\((--ui-bg[a-z-]*)\);/.exec(css)![1]!;

describe("code colours", () => {
  it("checks the themes the server and the editor highlight with", () => {
    expect(CODE_THEMES).toEqual({ light: githubLight.name, dark: githubDark.name });
    // The backgrounds below are Nuxt UI's: ours would need reading here.
    expect(css).not.toMatch(/--ui-bg[a-z-]*:/);
  });

  it("replaces colours only with rules this test can read, each for its own theme", () => {
    expect(overrides).toHaveLength(css.match(/\.shiki-code span:is\(/g)?.length ?? 0);
    for (const { scope, scheme, from } of overrides) {
      expect(scope).toBe(scheme === "light" ? ":root:not(.dark)" : ".dark");
      expect(themeColors(scheme), `${scheme} has no ${from}: drop its rule`).toContain(from);
    }
  });

  it.each(["light", "dark"] as const)("shows every %s colour at 4.5:1 or more, on a highlighted line too", (scheme) => {
    const backgrounds = ["--ui-bg", highlightToken].map((token) => ({ token, luminance: backgroundLuminance({ scheme, token }) }));
    const weak = themeColors(scheme).flatMap((color) => {
      const shown = overrides.find((override) => override.scheme === scheme && override.from === color)?.to ?? color;
      return backgrounds
        .map(({ token, luminance }) => ({ color, shown, token, ratio: Math.round(contrast({ text: hexLuminance(shown), background: luminance }) * 100) / 100 }))
        .filter(({ ratio }) => ratio < 4.5);
    });
    expect(weak).toEqual([]);
  });
});
