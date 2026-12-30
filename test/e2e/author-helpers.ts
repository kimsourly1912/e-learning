import { readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "better-auth/crypto";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";
import type { APIRequestContext, Page } from "@playwright/test";
import type { contract } from "#shared/contracts";

// Helpers for the e2e tests. No API sets `is_admin` or makes the first author (on purpose), so the author (and a ready,
// verified learner) is written straight into the Worker's local D1 (the same files `pnpm e2e:serve` uses). Signing in with a
// password is `signIn` in exam-helpers.ts.

interface SeedAuthorOptions {
  email: string;
  password: string;
}

/** An author who is not the admin, like everyone the admin approves (M27). */
export async function seedAuthor(options: SeedAuthorOptions) {
  const { email, password } = options;
  await seedUser({ email, password, isAuthor: true });
}

/**
 * Makes the account an admin, as `pnpm admin:grant` does: the category list and the /admin pages are the admin's (M27).
 * Call it after the account's last sign-in: an admin can't sign in with a password (M28, decision 0068), while a session
 * from before works, because every request reads the flag from the user row.
 */
export function grantAdmin(options: { email: string }) {
  const { email } = options;
  const db = openLocalDb();
  try {
    const { changes } = db.prepare("update user set is_admin = 1 where email = ?").run(email);
    if (Number(changes) !== 1) throw new Error(`No account to make an admin: ${email}`);
  } finally {
    db.close();
  }
}

interface SeedLearnerOptions {
  email: string;
  password: string;
}

/** A verified learner with a password (sign in with `signIn` in exam-helpers.ts). */
export async function seedLearner(options: SeedLearnerOptions) {
  const { email, password } = options;
  await seedUser({ email, password, isAuthor: false });
}

/** Cloudflare's published dummy token: its test secret accepts it. */
const DUMMY_TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

interface SignUpVerifiedOptions {
  request: APIRequestContext;
  origin: string;
  email: string;
  password: string;
  /** More fields for the sign-up body. */
  data?: Record<string, unknown>;
}

/**
 * A real sign-up through the API, then the password saved with the emailed link's token (decision 0092). The server checks the
 * Turnstile token with Cloudflare, so this needs internet (CI has it). The save signs in, so it uses a plain fetch: `request`
 * can share its cookies with a page, and the tests sign in themselves. The page the link opens is verify-email.spec.ts and
 * learn.spec.ts.
 */
export async function signUpVerified(options: SignUpVerifiedOptions) {
  const { request, origin, email, password, data = {} } = options;
  const response = await request.post(`${origin}/api/auth/sign-up/email`, {
    headers: { origin, "content-type": "application/json", "x-captcha-response": DUMMY_TURNSTILE_TOKEN },
    data: { email, name: "Learner", ...data },
  });
  if (response.status() !== 200) throw new Error(`The sign-up answered ${response.status()}`);
  const token = new URL(emailedPasswordLink(email)).pathname.split("/").at(-1);
  const saved = await fetch(`${origin}/api/auth/reset-password`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ token, newPassword: password }),
  });
  if (saved.status !== 200) throw new Error(`Saving the password answered ${saved.status}`);
}

/** The link in the newest "Choose your password" email to this address, from the outbox (nothing is really sent here). */
export function emailedPasswordLink(email: string) {
  const db = openLocalDb();
  try {
    const row = db
      .prepare("select payload_json as payload from outbox_messages where kind = 'email' and json_extract(payload_json, '$.to') = ? and json_extract(payload_json, '$.subject') = 'Choose your password' order by created_at desc limit 1")
      .get(email) as { payload: string } | undefined;
    const link = /https?:\/\/\S+/.exec((JSON.parse(row?.payload ?? "{}") as { text?: string }).text ?? "")?.[0];
    if (!link) throw new Error(`No link emailed to ${email}`);
    return link;
  } finally {
    db.close();
  }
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
  const db = openLocalDb();
  try {
    // One short transaction: the rows commit together, and the write lock is held for well under a millisecond.
    db.exec("begin immediate");
    db.prepare("insert into user (id, name, email, email_verified, is_admin, author_status, created_at, updated_at) values (?, 'Seeded', ?, 1, 0, ?, ?, ?)").run(userId, email, isAuthor ? "active" : "none", now, now);
    if (isAuthor) db.prepare("insert into author_profiles (user_id, public_name, updated_at) values (?, 'Seeded Author', ?)").run(userId, now);
    db.prepare("insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at) values (?, ?, 'credential', ?, ?, ?, ?)").run(
      crypto.randomUUID(),
      userId,
      userId,
      hash,
      now,
      now,
    );
    db.exec("commit");
  } finally {
    // Closing the connection rolls back a transaction a failed insert left open.
    db.close();
  }
}

const D1_STATE_DIR = ".wrangler/e2e-state/v3/d1/miniflare-D1DatabaseObject";

/**
 * Opens the e2e Worker's local D1 file (the one `pnpm e2e:serve` persists) with its own SQLite connection.
 *
 * Why not `wrangler d1 execute`: that starts a second workerd on the same file for every call. The Worker (workerd, in
 * WAL mode) has no busy timeout: a write that starts while another connection holds the write lock fails at once with
 * SQLITE_BUSY, which the app returns as a 500. So the only thing a helper can do is hold the write lock as briefly as
 * possible. A direct connection with `synchronous = NORMAL` (no fsync per commit in WAL mode) holds it for about
 * 0.2 ms, against 0.5 to 1.2 ms through wrangler, and skips wrangler's start-up on every call.
 *
 * The helper's own side is handled by SQLite itself: `busy_timeout` makes it wait for the Worker's lock.
 */
function openLocalDb() {
  const files = readdirSync(D1_STATE_DIR).filter((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite");
  if (files.length !== 1) throw new Error(`Expected one local D1 file in ${D1_STATE_DIR}, found ${files.length}. Is pnpm e2e:serve running?`);
  const db = new DatabaseSync(`${D1_STATE_DIR}/${files[0]}`);
  db.exec("pragma busy_timeout = 5000");
  db.exec("pragma synchronous = normal");
  return db;
}

interface RpcAsOptions {
  page: Page;
  origin: string;
}

/**
 * The app's typed API client, sending requests with the page's cookies (the signed-in author) and its origin. For
 * setup that would be slow through the UI, such as 20 exam questions.
 */
export function rpcAs(options: RpcAsOptions) {
  const { page, origin } = options;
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
  const db = openLocalDb();
  try {
    return db.prepare(sql).all() as T[];
  } finally {
    db.close();
  }
}
