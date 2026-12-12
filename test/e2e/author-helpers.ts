import { execFileSync } from "node:child_process";
import { hashPassword } from "better-auth/crypto";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";
import type { Page } from "@playwright/test";
import type { contract } from "#shared/contracts";

// Helpers for the e2e tests. `is_author` can't be set through the API (on purpose), so the author (and a ready,
// verified learner) is written straight into the Worker's local D1 (the same files `pnpm e2e:serve` uses). Signing in with a password needs no
// Turnstile or network.

export async function seedAuthor(email: string, password: string) {
  await seedUser({ email, password, isAuthor: true });
}

/** A verified learner with a password (no Turnstile needed to sign in). */
export async function seedLearner(email: string, password: string) {
  await seedUser({ email, password, isAuthor: false });
}

/** Marks an account's email as verified (a real sign-up leaves it unverified, and certificates wait for a verified email). */
export function verifyEmailLocally(email: string) {
  runLocalD1(["--command", `update user set email_verified = 1 where email = '${email}';`]);
}

interface SeedUserOptions {
  email: string;
  password: string;
  isAuthor: boolean;
}

async function seedUser(options: SeedUserOptions) {
  const { email, password, isAuthor } = options;
  const userId = crypto.randomUUID();
  const now = Date.now();
  const hash = await hashPassword(password);
  const sql = [
    `insert into user (id, name, email, email_verified, is_author, created_at, updated_at) values ('${userId}', 'Seeded', '${email}', 1, ${isAuthor ? 1 : 0}, ${now}, ${now});`,
    `insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at) values ('${crypto.randomUUID()}', '${userId}', 'credential', '${userId}', '${hash}', ${now}, ${now});`,
  ].join(" ");
  runLocalD1(["--command", sql]);
}

/**
 * Runs `wrangler d1 execute` on the e2e Worker's local D1. The running Worker holds the same SQLite file, so a
 * write from here can meet SQLITE_BUSY while a test in the other worker writes: wait a moment and run it again.
 */
function runLocalD1(args: string[]) {
  const command = ["exec", "wrangler", "d1", "execute", "DB", "--local", "--env", "staging", "--config", "wrangler.jsonc", "--persist-to", ".wrangler/e2e-state", ...args];
  for (let attempt = 1; ; attempt += 1) {
    try {
      return execFileSync("pnpm", command, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }).toString();
    } catch (error) {
      const output = String((error as { stderr?: Buffer; stdout?: Buffer }).stderr ?? "") + String((error as { stdout?: Buffer }).stdout ?? "");
      if (attempt >= 5 || !output.includes("SQLITE_BUSY")) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250 * attempt);
    }
  }
}

/**
 * The app's typed API client, sending requests with the page's cookies (the signed-in author) and its origin. For
 * setup that would be slow through the UI, such as 20 exam questions.
 */
export function rpcAs(page: Page, origin: string) {
  const link = new RPCLink({
    url: `${origin}/rpc`,
    fetch: async (request) => {
      const response = await page.request.fetch(request.url, {
        method: request.method,
        headers: { ...Object.fromEntries(request.headers), origin },
        data: request.method === "GET" ? undefined : Buffer.from(await request.arrayBuffer()),
      });
      return new Response(new Uint8Array(await response.body()), { status: response.status(), headers: response.headers() });
    },
  });
  return createORPCClient<ContractRouterClient<typeof contract>>(link);
}

/** Rows from the e2e Worker's local D1, for checks the UI can't show (for example: exactly one certificate row). */
export function queryLocalDb<T>(sql: string): T[] {
  const output = runLocalD1(["--json", "--command", sql]);
  const parsed = JSON.parse(output.slice(output.indexOf("["))) as { results: T[] }[];
  return parsed[0]?.results ?? [];
}
