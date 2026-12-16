import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

// Lets plain `node` run server code from the command line (`node --import ./server/db/ts-resolve.ts <file>`): maps
// the `#server/` and `#shared/` aliases to their folders and finds the `.ts` file behind an import written without
// an extension, as Nuxt and Vitest do. Node strips the types itself.

const ROOT = new URL("../../", import.meta.url);
const ALIASES: Record<string, string> = { "#server/": "server/", "#shared/": "shared/" };

function withTsFile(url: URL) {
  const path = fileURLToPath(url);
  if (/\.[cm]?[jt]s$/.test(path) && existsSync(path)) return url.href;
  for (const suffix of [".ts", "/index.ts"]) {
    if (existsSync(path + suffix)) return new URL(url.href + suffix).href;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const alias = Object.keys(ALIASES).find((prefix) => specifier.startsWith(prefix));
    let target: URL | null = null;
    if (alias) target = new URL(ALIASES[alias] + specifier.slice(alias.length), ROOT);
    else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) target = new URL(specifier, context.parentURL);
    const url = target && withTsFile(target);
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context);
  },
});
