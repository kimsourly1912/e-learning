// How the project's scripts start wrangler. No `#` alias imports here: `node scripts/admin-grant.ts` runs this file as is.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/**
 * How to run the project's wrangler: Node itself with wrangler's own bin script. Not `pnpm exec`: on Windows pnpm is
 * `pnpm.cmd`, which `execFileSync` can't start without a shell (spawnSync ENOENT), and a shell would need the SQL
 * quoted for cmd.exe. Node and a .js file work the same everywhere, and the arguments are passed as they are.
 */
export function wranglerCommand(args: string[]) {
  const packageFile = createRequire(import.meta.url).resolve("wrangler/package.json");
  const { bin } = JSON.parse(readFileSync(packageFile, "utf8")) as { bin: { wrangler: string } };
  return { file: process.execPath, args: [join(dirname(packageFile), bin.wrangler), ...args] };
}
