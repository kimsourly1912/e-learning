// The pure half of `pnpm admin:grant` (M27, decision 0067), tested in server/auth/tests/admin-grant.test.ts.

export const ADMIN_GRANT_ENVIRONMENTS = ["staging", "production"] as const;
export type AdminGrantEnvironment = (typeof ADMIN_GRANT_ENVIRONMENTS)[number];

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
  if (!found) throw new Error("Give the environment: --env staging or --env production");
  return found;
}

export interface AdminGrantSqlOptions {
  email: string;
  /** The audit row's id. */
  auditId: string;
  now: number;
}

/**
 * Three statements: the audit row (only when something will change), the flag (only for an existing, verified account),
 * and what the account is now. Running it again changes nothing.
 */
export function adminGrantSql(options: AdminGrantSqlOptions) {
  const { auditId, now } = options;
  const email = checkedEmail(options.email);
  if (!/^[0-9a-f-]{36}$/.test(auditId) || !Number.isSafeInteger(now)) throw new Error("Bad audit id or time");
  return [
    `INSERT INTO audit_events (id, actor_id, action, target_type, target_id, metadata_json, created_at) SELECT '${auditId}', NULL, 'admin.grant', 'user', id, '{}', ${now} FROM "user" WHERE email = '${email}' AND email_verified = 1 AND is_admin = 0;`,
    `UPDATE "user" SET is_admin = 1 WHERE email = '${email}' AND email_verified = 1 AND is_admin = 0;`,
    `SELECT email_verified AS verified, is_admin AS admin, (SELECT count(*) FROM audit_events WHERE id = '${auditId}') AS changed FROM "user" WHERE email = '${email}';`,
  ];
}

/**
 * Wrangler's arguments for running that SQL on the deployed database. `--config`: a build leaves a generated
 * .output/server/wrangler.json that wrangler would otherwise prefer.
 */
export function adminGrantArgs(options: { environment: AdminGrantEnvironment; sql: string }) {
  const { environment, sql } = options;
  return ["d1", "execute", "DB", "--config", "wrangler.jsonc", "--env", environment, "--remote", "--yes", "--json", "--command", sql];
}

export interface AdminGrantOutcome {
  ok: boolean;
  message: string;
}

/** Reads the last statement's rows. */
export function adminGrantOutcome(rows: { verified: number; admin: number; changed: number }[]): AdminGrantOutcome {
  const [row] = rows;
  if (!row) return { ok: false, message: "No account has this email. Nothing changed." };
  if (row.verified !== 1) return { ok: false, message: "This account hasn't verified its email. Nothing changed." };
  if (row.admin !== 1) return { ok: false, message: "The account is not an admin. Nothing changed." };
  return { ok: true, message: row.changed === 1 ? "Done: this account is now an admin." : "This account was already an admin. Nothing changed." };
}
