// `pnpm dev:seed`, with `pnpm dev` running: dev accounts and mock courses (server/dev/seed.ts), written to
// dev-accounts.local.md (not committed). NUXT_DEV_URL points it at another address than http://localhost:3000.
import { writeFileSync } from "node:fs";

const BASE = (process.env.NUXT_DEV_URL || "http://localhost:3000").replace(/\/$/, "");
const FILE = "dev-accounts.local.md";

interface SeedResult {
  password: string;
  accounts: { role: string; email: string }[];
  /** href: the course page, built by the server with courseHref (this script runs without the #shared alias). */
  courses: { id: string; title: string; href: string; created: boolean }[];
  /** How to make one of the accounts the admin. */
  adminStep: string;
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

try {
  const { password, accounts, courses, adminStep } = await seed();
  const lines = [
    "# Dev accounts",
    "",
    `Written by \`pnpm dev:seed\`. Local dev server only. Password for all: \`${password}\``,
    "",
    "| Role | Email |",
    "| --- | --- |",
    ...accounts.map((account) => `| ${account.role} | \`${account.email}\` |`),
    "",
    `${adminStep}. An admin can't sign in with a password: when signed out, or after 24 hours for the admin's actions, run \`pnpm dev:seed\` again and repeat the step.`,
    "",
    `Sign in: ${BASE}/sign-in. Author pages: ${BASE}/author. To open applications, set AUTHOR_APPLICATIONS_OPEN=true in .env.`,
    "",
  ];
  writeFileSync(FILE, lines.join("\n"));
  console.table(accounts);
  for (const course of courses) console.log(`${course.created ? "created" : "kept"}  ${BASE}${course.href}  ${course.title}`);
  console.log(`Password: ${password}\n${adminStep}\nSaved to ${FILE}`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
