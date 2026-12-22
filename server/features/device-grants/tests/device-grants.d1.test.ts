import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { auditEvents } from "#server/db/schema/audit";
import { courses } from "#server/db/schema/courses";
import { deviceGrants } from "#server/db/schema/device-grants";
import { sampleZip } from "#server/features/courses/tests/course-files";
import { createDeviceGrant, deviceActor, pollDeviceGrant, uploadCourse } from "#server/features/device-grants";
import { approveDeviceGrant } from "#server/features/device-grants/device-grants.service";
import { createLocalD1Db } from "#server/testing/d1";
import { createMemoryFileStore } from "#server/testing/files";
import { insertTestAuthor, TEST_AUTHOR_ID } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { DEVICE_OPEN_CODES_PER_IP } from "#shared/device-grants";

// Approve first, then upload (M26) on the Worker's driver: the guards that decide a race must fail the whole D1 batch.

const NOW = Date.parse("2026-12-22T00:00:00Z");
const ACTOR: Actor = { kind: "user", userId: TEST_AUTHOR_ID, emailVerified: true, isAdmin: false, isAuthor: true };

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
  await insertTestAuthor({ db, id: "author-2" });
}, 60_000);

beforeEach(async () => {
  await db.delete(deviceGrants);
  await db.delete(courses);
});

afterAll(async () => {
  await dispose();
});

const createCode = () => createDeviceGrant({ db, ip: "203.0.113.5", secret: "secret", now: NOW });

async function allowed() {
  const { deviceCode, userCode } = await createCode();
  await approveDeviceGrant({ db, actor: ACTOR, now: NOW, input: { userCode: userCode.replace("-", ""), target: "new" } });
  return deviceCode;
}

function outcomes(results: PromiseSettledResult<unknown>[]) {
  return results.map((result) => (result.status === "fulfilled" ? "ok" : (result.reason as { code?: string }).code ?? String(result.reason))).sort();
}

describe("device grants on local D1", () => {
  it("codes asked for at once can't pass the cap together; the refused ones leave no row", async () => {
    const results = await Promise.allSettled(Array.from({ length: 6 }, createCode));
    expect(outcomes(results)).toEqual([...Array.from({ length: 3 }, () => "TOO_MANY_OPEN_CODES"), ...Array.from({ length: 3 }, () => "ok")]);
    expect((await db.select().from(deviceGrants).all()).length).toBe(DEVICE_OPEN_CODES_PER_IP);
  });

  it("two authors who allow one code at once: one is told it worked, and the grant is theirs", async () => {
    const { userCode } = await createCode();
    const input = { userCode: userCode.replace("-", ""), target: "new" as const };
    const authors = [TEST_AUTHOR_ID, "author-2"];
    const results = await Promise.allSettled(authors.map((userId) => approveDeviceGrant({ db, actor: { ...ACTOR, userId }, now: NOW, input })));
    expect(outcomes(results)).toEqual(["DEVICE_CODE_NOT_FOUND", "ok"]);
    const winner = authors[results.findIndex((result) => result.status === "fulfilled")];
    expect(await db.select().from(deviceGrants).all()).toMatchObject([{ status: "approved", approvedBy: winner }]);
  });

  it("two polls at once get one token", async () => {
    const deviceCode = await allowed();
    const results = await Promise.all([1, 2].map(() => pollDeviceGrant({ db, deviceCode, now: NOW })));
    expect(results.filter((result) => result.status === "approved").length).toBe(1);
  });

  it("two uploads at once with one token save one course", async () => {
    const poll = await pollDeviceGrant({ db, deviceCode: await allowed(), now: NOW });
    if (poll.status !== "approved") throw new Error(poll.status);
    const actor = await deviceActor({ db, authorization: `Bearer ${poll.uploadToken}`, now: NOW });
    const files = createMemoryFileStore();
    const send = () => uploadCourse({ db, actor: actor!, files: files.store, bytes: sampleZip(), requestId: newId(), now: NOW, afterCommit: () => {} });
    expect(outcomes(await Promise.allSettled([send(), send()]))).toEqual(["UPLOAD_TOKEN_INVALID", "ok"]);
    const saved = await db.select().from(courses).all();
    expect(saved.length).toBe(1);
    expect((await db.select().from(auditEvents).all()).map((row) => row.targetId)).toEqual([saved[0]!.id]);
  });
});
