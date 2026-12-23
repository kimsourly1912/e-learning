// What a fresh copy of the built Worker reads before its first request (decision 0079). Cloudflare gives that 1 second
// of CPU, and one static import in a middleware or plugin file can bring a whole feature into it. Time swings too much
// to test, size doesn't. Pure: takes the built config and the server files' text. scripts/check-worker-start.ts runs
// it on a build.
import { posix } from "node:path";
import ts from "typescript";

export interface BuiltWorkerConfig {
  no_bundle?: boolean;
  rules?: { type: string; globs: string[] }[];
}

const ENTRY = "index.mjs";
export const START_LIMIT_BYTES = 1024 * 1024;

/** The files this one imports or re-exports with a statement, as paths from the server folder. `import()` is not one. */
function staticImports(options: { path: string; text: string }) {
  const { path, text } = options;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  return source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return [];
    const from = statement.moduleSpecifier;
    if (!from || !ts.isStringLiteral(from) || !from.text.startsWith(".")) return [];
    return posix.join(posix.dirname(path), from.text);
  });
}

export interface CheckWorkerStartOptions {
  config: BuiltWorkerConfig;
  /** Every `.mjs` file of the built server: its path from that folder (with `/`) and its text. */
  files: ReadonlyMap<string, string>;
}

/** `bytes` is what the Worker reads at start; `problems` is empty when that stays small. */
export function checkWorkerStart(options: CheckWorkerStartOptions) {
  const { config, files } = options;
  const problems: string[] = [];
  if (config.no_bundle !== true) problems.push("no_bundle isn't true: wrangler joins the server into one file, all of it read at every start");
  if (!config.rules?.some((rule) => rule.type === "ESModule" && rule.globs.includes("**/*.mjs"))) {
    problems.push('no "ESModule" rule for "**/*.mjs": the server\'s other files aren\'t uploaded');
  }
  if (!files.has(ENTRY)) problems.push(`no ${ENTRY}, so the size at start can't be checked`);

  const reached = new Map<string, number>();
  const queue = [ENTRY];
  for (const path of queue) {
    const text = files.get(path);
    if (text === undefined || reached.has(path)) continue;
    reached.set(path, Buffer.byteLength(text));
    queue.push(...staticImports({ path, text }));
  }

  const bytes = [...reached.values()].reduce((sum, size) => sum + size, 0);
  if (bytes > START_LIMIT_BYTES) {
    const largest = [...reached].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([path, size]) => `${path} (${toKiB(size)})`);
    problems.push(
      `the Worker reads ${toKiB(bytes)} at every start, over ${toKiB(START_LIMIT_BYTES)}. Largest: ${largest.join(", ")}. ` +
        "In server/middleware and server/plugins, load a feature or auth with `await import()` inside the handler",
    );
  }
  return { bytes, problems };
}

export function toKiB(bytes: number) {
  return `${Math.round(bytes / 1024)} KiB`;
}
