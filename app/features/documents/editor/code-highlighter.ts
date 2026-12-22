import { createHighlighterCore } from "shiki/core";
import type { HighlighterCore } from "shiki/core";
import { createJavaScriptRawEngine } from "shiki/engine/javascript";
import githubDark from "shiki/themes/github-dark.mjs";
import githubLight from "shiki/themes/github-light.mjs";
import { CODE_THEMES } from "#shared/documents";
import type { CodeGrammar } from "#shared/documents";
import type { CodeToken, HighlightOptions } from "./code-colors";

// Shiki in the browser (M24, decision 0064), with the grammars, themes and engine the server highlights saved lessons
// with (server/features/courses/document-tree.rules.ts), so the editor shows the learner's colours. Heavy: loaded only
// with `import()`, by code-colors.ts, and each grammar only when a block uses it.

const GRAMMARS = {
  css: () => import("@shikijs/langs-precompiled/css"),
  diff: () => import("@shikijs/langs-precompiled/diff"),
  html: () => import("@shikijs/langs-precompiled/html"),
  javascript: () => import("@shikijs/langs-precompiled/javascript"),
  json: () => import("@shikijs/langs-precompiled/json"),
  markdown: () => import("@shikijs/langs-precompiled/markdown"),
  shellscript: () => import("@shikijs/langs-precompiled/shellscript"),
  sql: () => import("@shikijs/langs-precompiled/sql"),
  typescript: () => import("@shikijs/langs-precompiled/typescript"),
  vue: () => import("@shikijs/langs-precompiled/vue"),
  yaml: () => import("@shikijs/langs-precompiled/yaml"),
} satisfies Record<CodeGrammar, unknown>;

let highlighter: Promise<HighlighterCore> | undefined;

/** The coloured pieces of `code`, each with the server's own `--shiki-light` and `--shiki-dark` style. */
export async function highlightCode(options: HighlightOptions): Promise<CodeToken[]> {
  const { code, grammar } = options;
  highlighter ??= createHighlighterCore({ themes: [githubLight, githubDark], langs: [], engine: createJavaScriptRawEngine() }).catch((error) => {
    // Forgotten, so the next block tries again: one failed load must not leave all code plain until a reload.
    highlighter = undefined;
    throw error;
  });
  const shiki = await highlighter;
  if (!shiki.getLoadedLanguages().includes(grammar)) await shiki.loadLanguage(GRAMMARS[grammar]);
  const { tokens } = shiki.codeToTokens(code, { lang: grammar, themes: CODE_THEMES, defaultColor: false });
  return tokens.flat().map((token) => ({
    from: token.offset,
    to: token.offset + token.content.length,
    style: Object.entries(token.htmlStyle ?? {}).map(([key, value]) => `${key}:${value}`).join(";"),
  }));
}
