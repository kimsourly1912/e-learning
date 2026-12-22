import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { courses } from "#server/db/schema/courses";
import { user } from "#server/db/schema/auth";
import { deviceGrants } from "#server/db/schema/device-grants";
import { buildPublishableCourse } from "#server/features/courses/tests/fixtures";
import { createAuthorTestDb } from "#server/testing/db";
import { TEST_AUTHOR_ID } from "#server/testing/users";
import type { Db } from "#server/utils/db";

// What the device_grants table itself refuses (M26), whatever the service does.

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

type Grant = typeof deviceGrants.$inferInsert;
let count = 0;

function grant(values: Partial<Grant> = {}): Grant {
  count += 1;
  return { id: `g${count}`, deviceCodeHash: `hash-${count}`, userCode: "BCDFGHJK", createdAt: 1, codeExpiresAt: 2, createdIpHash: "ip", ...values };
}

const insert = (values: Partial<Grant>) => db.insert(deviceGrants).values(grant(values));
const approved = { status: "approved", approvedBy: TEST_AUTHOR_ID } as const;
const token = { uploadTokenHash: "token", tokenExpiresAt: 3 };

describe("device_grants", () => {
  it.each<[string, Partial<Grant>]>([
    ["an unknown status", { status: "open" as never }],
    ["a code of another length", { userCode: "BCDF-GHJK" }],
    ["approved without an approver", { status: "approved" }],
    ["used without an approver", { status: "used", ...token }],
    ["used without a token", { ...approved, status: "used" }],
    ["a token before approval", token],
    ["a token on a denied code", { ...approved, status: "denied", ...token }],
    ["a token that never expires", { ...approved, uploadTokenHash: "token" }],
    ["a version without its course", { ...approved, targetVersion: 1 }],
    ["an update without its course", { ...approved, targetUpdateId: "u1" }],
    ["an approver who doesn't exist", { ...approved, approvedBy: "nobody" }],
  ])("refuses %s", async (_name, values) => {
    await expect(insert(values)).rejects.toThrow();
    expect(await db.select().from(deviceGrants).all()).toEqual([]);
  });

  it("keeps a waiting code's letters, the device code and the token unique; decided codes free their letters", async () => {
    await insert({ deviceCodeHash: "same", ...approved, ...token });
    await insert({});
    await expect(insert({})).rejects.toThrow();
    await expect(insert({ userCode: "KKKKKKKK", deviceCodeHash: "same" })).rejects.toThrow();
    await expect(insert({ ...approved, ...token })).rejects.toThrow();
  });

  it("goes with its target course and with its approver", async () => {
    const { courseId } = await buildPublishableCourse({ db });
    await insert({ ...approved, targetCourseId: courseId, targetVersion: 1 });
    await insert({ ...approved });
    await db.delete(courses).where(eq(courses.id, courseId));
    expect((await db.select().from(deviceGrants).all()).length).toBe(1);
    await db.delete(user).where(eq(user.id, TEST_AUTHOR_ID));
    expect(await db.select().from(deviceGrants).all()).toEqual([]);
  });
});
