import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// docs/design/ui-standard.md, Styling: the rules a machine can check in every app template. Change the doc and this
// test together; never add an exception here alone.

const ROOT = resolve(import.meta.dirname, "../..");
const APP_DIR = join(ROOT, "app");

const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const COLOR_UTILITY = "text|bg|border|ring|fill|stroke|from|via|to|divide|outline|decoration|placeholder|caret|accent";
const RAW_PALETTE = new RegExp(`^(?:${COLOR_UTILITY})-(?:${PALETTE})-\\d{2,3}(?:/\\d+)?$`);
const RAW_BLACK_WHITE = new RegExp(`^(?:${COLOR_UTILITY})-(?:black|white)(?:/\\d+)?$`);
/** Arbitrary values allowed: layout geometry only (grid templates, offsets) and the leaderboard's spec'd bar. */
const ALLOWED_ARBITRARY = /^(?:grid-cols|grid-rows|top|bottom|left|right|start|end)-\[|^shadow-\[inset_3px_0_0_var\(--ui-secondary\)\]$/;
const BANNED_LOOKS = /^(?:rounded(?:-(?:xs|sm|md|lg|xl|2xl|3xl|4xl))?|shadow(?:-(?:xs|sm|md|lg|xl|2xl))?|bg-gradient-.+|bg-linear-.+|font-(?:thin|extralight|light|bold|extrabold|black))$/;
/** Raw black and white stay only where it is media (docs/design/ui-standard.md, Not allowed). */
const BLACK_WHITE_FILES = new Set(["app/features/learn/components/VideoPlayer.vue"]);

function listVueFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".vue"))
    .map((entry) => join(entry.parentPath, entry.name));
}

function templateOf(source: string) {
  return source
    .replace(/<script\b[\s\S]*?<\/script>/g, "")
    .replace(/<style\b[\s\S]*?<\/style>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

/** Class tokens from class="…" and :class="…", with variant prefixes (sm:, hover:, max-[399px]:) split off. */
function classTokens(template: string) {
  const values = [...template.matchAll(/\s:?class="([^"]*)"/g)].map((match) => match[1] ?? "");
  return values
    // A token is class characters and [bracketed values], so var(--x) inside brackets stays whole.
    .flatMap((value) => value.match(/(?:[\w!:./%-]|\[[^\]]*\])+/g) ?? [])
    .map((token) => {
      const parts = token.split(/:(?![^[]*\])/);
      return { token, variants: parts.slice(0, -1), utility: (parts.at(-1) ?? "").replace(/^!/, "") };
    });
}

interface FindUiViolationsOptions {
  file: string;
  source: string;
}

export function findUiViolations(options: FindUiViolationsOptions) {
  const { file, source } = options;
  const template = templateOf(source);
  const problems: string[] = [];

  for (const element of template.matchAll(/<(button|select|textarea|form)\b/g)) {
    problems.push(`raw <${element[1]}>: use the Nuxt UI component`);
  }

  for (const { token, variants, utility } of classTokens(template)) {
    if (variants.includes("dark")) problems.push(`${token}: no dark: classes, use a token`);
    else if (utility.includes("-[") && !ALLOWED_ARBITRARY.test(utility)) {
      problems.push(`${token}: arbitrary value, use the scale or a token`);
    } else if (RAW_PALETTE.test(utility)) problems.push(`${token}: raw palette colour, use a semantic token`);
    else if (RAW_BLACK_WHITE.test(utility) && !BLACK_WHITE_FILES.has(file)) {
      problems.push(`${token}: raw black or white, use a semantic token`);
    } else if (BANNED_LOOKS.test(utility)) problems.push(`${token}: not in the design (corners, shadow, weight)`);
  }
  return problems;
}

/** Feedback: a yes/no before a remove is `useConfirm()` (a UModal), never the browser's own boxes. */
const NATIVE_DIALOG = /(?<![\w.$])(?:window\.)?(?:confirm|alert|prompt)\s*\(/;

export function usesNativeDialog(source: string) {
  return NATIVE_DIALOG.test(source.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));
}

/** Wording: dates print through ~/utils/day. The others name a calendar day, or match the certificate's PDF. */
const DATE_FORMATS = /\bDateTimeFormat\b|\.toLocale(?:Date|Time)String\(|\.toLocaleString\(\s*(?:undefined|\))/;
const DATE_FORMAT_FILES = new Set([
  "app/utils/day.ts",
  "app/features/admin/utils/day-range.ts",
  "app/features/certificates/utils/format.ts",
  "app/features/leaderboard/utils/badges.ts",
]);

describe("dates print the same everywhere", () => {
  const files = readdirSync(APP_DIR, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(?:vue|ts)$/.test(entry.name))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));

  it("with formatDay and formatDayTime (~/utils/day), not a format of their own", () => {
    const own = files.filter((file) => DATE_FORMATS.test(readFileSync(join(ROOT, file), "utf8")));
    expect(own.toSorted()).toEqual([...DATE_FORMAT_FILES].toSorted());
  });
});

describe("no browser confirm, alert or prompt in the app", () => {
  const files = readdirSync(APP_DIR, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(?:vue|ts)$/.test(entry.name) && !entry.parentPath.includes("tests"))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));

  it.each(files)("%s asks with useConfirm()", (file) => {
    expect(usesNativeDialog(readFileSync(join(ROOT, file), "utf8"))).toBe(false);
  });

  it("the check itself catches them", () => {
    expect(usesNativeDialog("if (!window.confirm(`Remove?`)) return;")).toBe(true);
    expect(usesNativeDialog("alert('x')")).toBe(true);
    expect(usesNativeDialog("const name = prompt (\"Name\");")).toBe(true);
    expect(usesNativeDialog("await askConfirm({ title })")).toBe(false);
    expect(usesNativeDialog("rpc.report.confirm(input)")).toBe(false);
    expect(usesNativeDialog("// window.confirm( was used here")).toBe(false);
  });
});

describe("UI standard in app templates", () => {
  const files = listVueFiles(APP_DIR).map((file) => relative(ROOT, file).replaceAll("\\", "/"));

  it.each(files)("%s follows docs/design/ui-standard.md", (file) => {
    expect(findUiViolations({ file, source: readFileSync(join(ROOT, file), "utf8") })).toEqual([]);
  });

  it("the check itself catches violations", () => {
    const source = `
<script setup lang="ts">
const odd = list[0]; // script is not scanned: text-[11px]
</script>
<template>
  <!-- <button> in a comment is fine -->
  <button class="text-[11px] tracking-[.08em] text-orange-700 dark:text-orange-400 bg-white rounded-lg shadow-sm font-bold">
    <form />
  </button>
  <div :class="ok ? 'border-red-600/50' : 'sm:p-[18px]'" />
  <div class="lg:grid-cols-[minmax(0,1fr)_20rem] max-[399px]:hidden top-[57px] rounded-full text-2xs text-accent" />
</template>`;
    expect(findUiViolations({ file: "app/x.vue", source })).toEqual([
      "raw <button>: use the Nuxt UI component",
      "raw <form>: use the Nuxt UI component",
      "text-[11px]: arbitrary value, use the scale or a token",
      "tracking-[.08em]: arbitrary value, use the scale or a token",
      "text-orange-700: raw palette colour, use a semantic token",
      "dark:text-orange-400: no dark: classes, use a token",
      "bg-white: raw black or white, use a semantic token",
      "rounded-lg: not in the design (corners, shadow, weight)",
      "shadow-sm: not in the design (corners, shadow, weight)",
      "font-bold: not in the design (corners, shadow, weight)",
      "border-red-600/50: raw palette colour, use a semantic token",
      "sm:p-[18px]: arbitrary value, use the scale or a token",
    ]);
    expect(findUiViolations({ file: "app/features/learn/components/VideoPlayer.vue", source: '<div class="bg-black text-white" />' })).toEqual([]);
  });
});
