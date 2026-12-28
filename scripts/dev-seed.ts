// `pnpm dev:seed`, with `pnpm dev` running: dev accounts and mock courses (server/dev/seed.ts), written to
// dev-accounts.local.md (not committed). Then it grants the admin account its flag in this folder's local database.
// NUXT_DEV_URL points it at another address than http://localhost:3000.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const BASE = (process.env.NUXT_DEV_URL || "http://localhost:3000").replace(/\/$/, "");
const FILE = "dev-accounts.local.md";

interface SeedResult {
  password: string;
  accounts: { role: string; email: string }[];
  /** href: the course page, built by the server with courseHref (this script runs without the #shared alias). */
  courses: { id: string; title: string; href: string; created: boolean }[];
  /** The account to make the admin. */
  adminEmail: string;
}

async function seed(): Promise<SeedResult> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/_nitro/tasks/dev:seed`);
  } catch {
    throw new Error(`The dev server doesn't answer at ${BASE}. Start it with \`pnpm dev\`, or set NUXT_DEV_URL.`);
  }
  const body = (await response.json().catch(() => null)) as { result?: SeedResult; message?: string } | null;
  if (!response.ok || !body?.result) throw new Error(body?.message || `The seed failed (${response.status})`);
  return body.result;
}

/** No server code writes the flag (decision 0067): `pnpm admin:grant` does, here on the local database. */
function grantAdmin(email: string) {
  execFileSync(process.execPath, ["scripts/admin-grant.ts", "--env", "local", "--email", email], { stdio: ["ignore", "inherit", "inherit"] });
}

try {
  const { password, accounts, courses, adminEmail } = await seed();
  grantAdmin(adminEmail);
  const lines = [
    "# Dev accounts",
    "",
    `Written by \`pnpm dev:seed\`. Local dev server only. Password for all: \`${password}\``,
    "",
    "| Role | Email |",
    "| --- | --- |",
    ...accounts.map((account) => `| ${account.role} | \`${account.email}\` |`),
    "",
    `Sign in: ${BASE}/sign-in. Author pages: ${BASE}/author. Admin pages: ${BASE}/admin. To open applications, set AUTHOR_APPLICATIONS_OPEN=true in .env.`,
    "",
  ];
  writeFileSync(FILE, lines.join("\n"));
  console.table(accounts);
  for (const course of courses) console.log(`${course.created ? "created" : "kept"}  ${BASE}${course.href}  ${course.title}`);
  console.log(`Password: ${password}\nSaved to ${FILE}`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
