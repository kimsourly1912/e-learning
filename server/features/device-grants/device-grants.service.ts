import { findAuthorStatus } from "#server/auth/account-rows";
import { requireUserId } from "#server/auth/actor";
import type { Actor, DeviceActor } from "#server/auth/actor";
import { replaceTargetOf, versionConflictError } from "#server/features/courses";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isUniqueViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import type { DeviceGrantApproveInput, DeviceGrantCodeInput, DeviceGrantView } from "#shared/contracts/device-grant";
import {
  DEVICE_CODE_SECONDS,
  DEVICE_OPEN_CODES_PER_IP,
  DEVICE_POLL_SECONDS,
  formatUserCode,
  UPLOAD_TOKEN_PREFIX,
  UPLOAD_TOKEN_SECONDS,
} from "#shared/device-grants";
import { deviceCodeNotFoundError, tooManyOpenCodesError } from "./device-grants.errors";
import {
  approveGrantStatement,
  confirmOpenCodesStatement,
  deleteOldGrantsStatement,
  denyGrantStatement,
  expireOldCodesStatement,
  findGrantByDeviceCode,
  findGrantByUploadToken,
  findNextCodeExpiry,
  findOpenGrant,
  insertGrantStatement,
  issueTokenStatement,
  recordPollStatement,
} from "./device-grants.repository";
import { bearerUploadToken, hashIp, hashSecret, randomSecret, randomUserCode } from "./device-grants.rules";

// Approve first, then upload (M26, decision 0066), up to the token: an AI asks for a code, an author allows or denies
// it, the AI collects its token once. The save itself is upload.service.ts. Codes and tokens are answered once and
// never logged; the table has only their hashes.

const DAY_MS = 24 * 60 * 60 * 1000;
const USER_CODE_TRIES = 3;

/** Runs steps whose guards mean "someone was first": false instead of a throw when one fails. */
async function runGuarded(options: { db: Db; steps: BatchStep[] }) {
  try {
    await runBatch(options);
    return true;
  } catch (error) {
    if (isBatchGuardError(error)) return false;
    throw error;
  }
}

export interface CreateDeviceGrantOptions {
  db: Db;
  /** The caller's IP as clientIpKey gives it. Only its HMAC is stored. */
  ip: string;
  /** The server's secret, the HMAC's key. */
  secret: string;
  now: number;
}

/** A new code. 429 TOO_MANY_OPEN_CODES while the IP has 3 waiting already. */
export async function createDeviceGrant(options: CreateDeviceGrantOptions) {
  const { db, ip, secret, now } = options;
  const createdIpHash = await hashIp({ ip, secret });
  const deviceCode = randomSecret();
  const deviceCodeHash = await hashSecret(deviceCode);
  for (let attempt = 1; ; attempt += 1) {
    const id = newId();
    const userCode = randomUserCode();
    try {
      const created = await runGuarded({
        db,
        steps: [
          { statement: expireOldCodesStatement({ db, now }) },
          { statement: insertGrantStatement({ db, id, deviceCodeHash, userCode, createdIpHash, now, codeExpiresAt: now + DEVICE_CODE_SECONDS * 1000 }) },
          { statement: confirmOpenCodesStatement({ db, id, ipHash: createdIpHash, now, max: DEVICE_OPEN_CODES_PER_IP }), expectRows: 1 },
        ],
      });
      if (created) return { deviceCode, userCode: formatUserCode(userCode) };
    } catch (error) {
      // The same 8 letters are waiting for someone else (1 in billions): draw again.
      if (attempt < USER_CODE_TRIES && isUniqueViolation({ error, indexName: "device_grants.user_code" })) continue;
      throw error;
    }
    const nextExpiry = await findNextCodeExpiry({ db, ipHash: createdIpHash, now });
    throw tooManyOpenCodesError(Math.max(1, Math.ceil(((nextExpiry ?? now) - now) / 1000)));
  }
}

/** RFC 8628's answers (3.5), and the token once. */
export type DevicePollResult =
  | { status: "authorization_pending" | "slow_down" | "access_denied" | "expired_token" }
  | { status: "approved"; uploadToken: string };

/**
 * One poll. An unknown code answers expired_token too: grants are deleted a day after they end. The token is given out
 * by the first poll after Allow; every later one gets expired_token.
 */
export async function pollDeviceGrant(options: { db: Db; deviceCode: string; now: number }): Promise<DevicePollResult> {
  const { db, deviceCode, now } = options;
  const grant = await findGrantByDeviceCode({ db, deviceCodeHash: await hashSecret(deviceCode) });
  if (grant?.status === "denied") return { status: "access_denied" };
  const live = grant && (grant.status === "pending" || grant.status === "approved") && grant.codeExpiresAt > now && grant.uploadTokenHash === null;
  if (!live) return { status: "expired_token" };

  const { id, status } = grant;
  const inTime = await runGuarded({ db, steps: [{ statement: recordPollStatement({ db, id, now, minGapMs: DEVICE_POLL_SECONDS * 1000 }), expectRows: 1 }] });
  if (!inTime) return { status: "slow_down" };
  if (status === "pending") return { status: "authorization_pending" };

  const uploadToken = `${UPLOAD_TOKEN_PREFIX}${randomSecret()}`;
  const uploadTokenHash = await hashSecret(uploadToken);
  const issued = await runGuarded({
    db,
    steps: [{ statement: issueTokenStatement({ db, id, uploadTokenHash, tokenExpiresAt: now + UPLOAD_TOKEN_SECONDS * 1000, now }), expectRows: 1 }],
  });
  return issued ? { status: "approved", uploadToken } : { status: "expired_token" };
}

export interface DeviceGrantContext {
  db: Db;
  /** From the session, never the client. */
  actor: Actor;
  now: number;
}

export async function lookupDeviceGrant(options: DeviceGrantContext & { input: DeviceGrantCodeInput }): Promise<DeviceGrantView> {
  const { db, now, input } = options;
  const grant = await findOpenGrant({ db, userCode: input.userCode, now });
  if (!grant) throw deviceCodeNotFoundError();
  return { userCode: formatUserCode(grant.userCode), createdAt: grant.createdAt, expiresAt: grant.codeExpiresAt };
}

/** Allows one save, as a new draft or into one of the approver's own courses at the version they saw. */
export async function approveDeviceGrant(options: DeviceGrantContext & { input: DeviceGrantApproveInput }) {
  const { db, actor, now, input } = options;
  const { userCode, target } = input;
  const approvedBy = requireUserId(actor);
  if (!(await findOpenGrant({ db, userCode, now }))) throw deviceCodeNotFoundError();

  let course: DeviceActor["target"] = null;
  if (target !== "new") {
    const { version, updateId } = await replaceTargetOf({ db, actorId: approvedBy, courseId: target.courseId });
    if (version !== target.expectedVersion) throw versionConflictError(version);
    course = { courseId: target.courseId, version, updateId };
  }
  const approved = await runGuarded({ db, steps: [{ statement: approveGrantStatement({ db, userCode, approvedBy, target: course, now }), expectRows: 1 }] });
  if (!approved) throw deviceCodeNotFoundError();
  return { ok: true as const };
}

export async function denyDeviceGrant(options: DeviceGrantContext & { input: DeviceGrantCodeInput }) {
  const { db, now, input } = options;
  const denied = await runGuarded({ db, steps: [{ statement: denyGrantStatement({ db, userCode: input.userCode, now }), expectRows: 1 }] });
  if (!denied) throw deviceCodeNotFoundError();
  return { ok: true as const };
}

/**
 * The actor of an upload token, or null for a missing, wrong, used or expired one. The token comes from the
 * Authorization header alone, never a cookie, and the approver's user row is read again.
 */
export async function deviceActor(options: { db: Db; authorization: string | null; now: number }): Promise<DeviceActor | null> {
  const { db, authorization, now } = options;
  const token = bearerUploadToken(authorization);
  if (!token) return null;
  const grant = await findGrantByUploadToken({ db, uploadTokenHash: await hashSecret(token), now });
  if (!grant?.approvedBy) return null;
  const { id: grantId, approvedBy: userId, targetCourseId, targetVersion, targetUpdateId } = grant;
  const isAuthor = (await findAuthorStatus({ db, userId })) === "active";
  // The table keeps course and version together (device_grants_target).
  const target = targetCourseId !== null && targetVersion !== null ? { courseId: targetCourseId, version: targetVersion, updateId: targetUpdateId } : null;
  return { kind: "device", userId, grantId, isAuthor, target };
}

/** The daily cleanup: grants a day after their token (or a code never collected) expired. A used one's token has expired by then. */
export async function deleteOldDeviceGrants(options: { db: Db; now: number }) {
  const { db, now } = options;
  await runBatch({ db, steps: [{ statement: deleteOldGrantsStatement({ db, before: now - DAY_MS }) }] });
}
