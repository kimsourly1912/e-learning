// The pure half of `pnpm admin:grant` (M27, decision 0067; --env local and --revoke since M28, decision 0068), tested in test/unit/admin-grant.test.ts.

export const ADMIN_GRANT_ENVIRONMENTS = ["local", "staging", "production"] as const;
export type AdminGrantEnvironment = (typeof ADMIN_GRANT_ENVIRONMENTS)[number];

/** Where `pnpm dev` keeps its database (NuxtHub), from the project folder. */
export const LOCAL_DB_FILE = ".data/db/sqlite.db";

// Stricter than an email may be, on purpose: `wrangler d1 execute` takes no bound parameters, so the address goes into the
// SQL text. No quote, space, semicolon or backslash can pass.
const EMAIL_RE = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** The address as Better Auth stores it (lower case), or an error that says what is wrong. */
export function checkedEmail(value: string | undefined) {
  const email = (value ?? "").trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new Error("Give one plain email address: --email name@example.com");
  return email;
}

export function checkedEnvironment(value: string | undefined): AdminGrantEnvironment {
  const found = ADMIN_GRANT_ENVIRONMENTS.find((name) => name === value);
  if (!found) throw new Error("Give the environment: --env local, --env staging or --env production");
  return found;
}

export interface AdminGrantSqlOptions {
  email: string;
  /** The audit row's id. */
  auditId: string;
  now: number;
}

interface StatementOptions extends AdminGrantSqlOptions {
  action: "admin.grant" | "admin.revoke";
  /** Which accounts the change is for, besides the email. */
  where: string;
  /** The changes, given the condition that finds the account. */
  changes: (account: string) => string[];
}

/**
 * The audit row (only when something will change), the changes, and what the account is now. One command runs them all
 * together (D1 runs a command's statements as one batch); running it again changes nothing.
 */
function adminStatements(options: StatementOptions) {
  const { auditId, now, action, where, changes } = options;
  const email = checkedEmail(options.email);
  if (!/^[0-9a-f-]{36}$/.test(auditId) || !Number.isSafeInteger(now)) throw new Error("Bad audit id or time");
  const account = `email = '${email}' AND ${where}`;
  return [
    `INSERT INTO audit_events (id, actor_id, action, target_type, target_id, metadata_json, created_at) SELECT '${auditId}', NULL, '${action}', 'user', id, '{}', ${now} FROM "user" WHERE ${account};`,
    ...changes(account),
    `SELECT email_verified AS verified, is_admin AS admin, suspended_at IS NOT NULL AS suspended, (SELECT count(*) FROM audit_events WHERE id = '${auditId}') AS changed FROM "user" WHERE email = '${email}';`,
  ];
}

/** The flag, only for an existing, verified account that isn't suspended (it could not sign in). */
export function adminGrantSql(options: AdminGrantSqlOptions) {
  return adminStatements({
    ...options,
    action: "admin.grant",
    where: "email_verified = 1 AND suspended_at IS NULL AND is_admin = 0",
    changes: (account) => [`UPDATE "user" SET is_admin = 1 WHERE ${account};`],
  });
}

/**
 * Takes the flag back and signs the account out everywhere, so a lost admin account is closed at once. The sessions go
 * first: they are found by the flag.
 */
export function adminRevokeSql(options: AdminGrantSqlOptions) {
  return adminStatements({
    ...options,
    action: "admin.revoke",
    where: "is_admin = 1",
    changes: (account) => [
      `DELETE FROM session WHERE user_id IN (SELECT id FROM "user" WHERE ${account});`,
      `UPDATE "user" SET is_admin = 0 WHERE ${account};`,
    ],
  });
}

/**
 * Wrangler's arguments for running that SQL on the deployed database. `--config`: a build leaves a generated
 * .output/server/wrangler.json that wrangler would otherwise prefer.
 */
export function adminGrantArgs(options: { environment: Exclude<AdminGrantEnvironment, "local">; sql: string }) {
  const { environment, sql } = options;
  return ["d1", "execute", "DB", "--config", "wrangler.jsonc", "--env", environment, "--remote", "--yes", "--json", "--command", sql];
}

export interface AdminGrantOutcome {
  ok: boolean;
  message: string;
}

/** The last statement's row. */
export interface AdminGrantRow {
  verified: number;
  admin: number;
  suspended: number;
  changed: number;
}

/** Reads the last statement's rows. */
export function adminGrantOutcome(rows: AdminGrantRow[]): AdminGrantOutcome {
  const [row] = rows;
  if (!row) return { ok: false, message: "No account has this email. Nothing changed." };
  if (row.verified !== 1) return { ok: false, message: "This account hasn't verified its email. Nothing changed." };
  if (row.suspended === 1 && row.admin !== 1) return { ok: false, message: "This account is suspended. Nothing changed." };
  if (row.admin !== 1) return { ok: false, message: "The account is not an admin. Nothing changed." };
  return { ok: true, message: row.changed === 1 ? "Done: this account is now an admin. It signs in with Google only." : "This account was already an admin. Nothing changed." };
}

export function adminRevokeOutcome(rows: AdminGrantRow[]): AdminGrantOutcome {
  const [row] = rows;
  if (!row) return { ok: false, message: "No account has this email. Nothing changed." };
  if (row.admin === 1) return { ok: false, message: "The account is still an admin. Nothing changed." };
  return { ok: true, message: row.changed === 1 ? "Done: this account is no longer an admin and is signed out everywhere." : "This account wasn't an admin. Nothing changed." };
}
