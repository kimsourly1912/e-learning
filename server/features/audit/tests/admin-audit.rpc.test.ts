import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, SCRIPT_AUDIT_ACTIONS } from "#shared/audit";
import type { AdminAuditListView } from "#shared/contracts/admin";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { auditEvents } from "#server/db/schema/audit";
import { user } from "#server/db/schema/auth";
import { authorProfiles } from "#server/db/schema/authors";
import { forgetUserInAuditStatement } from "#server/features/audit";
import { buildLearnerCourse, newLearner } from "#server/features/progress/tests/fixtures";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import { insertTestUser, TEST_AUTHOR_ID } from "#server/testing/users";
import type { Db } from "#server/utils/db";

const handler = createRpcHandler({ router, policies: POLICIES });
const ADMIN: Actor = { kind: "user", userId: "admin-1", emailVerified: true, isAdmin: true, isAuthor: false };
const T0 = Date.parse("2026-12-23T03:00:00Z");

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  await insertTestUser({ db, id: "admin-1", emailVerified: true });
  await db.delete(auditEvents);
});

const write = (id: string, values: Partial<typeof auditEvents.$inferInsert> = {}) =>
  db.insert(auditEvents).values({ id, actorId: "admin-1", action: "admin.user.suspend", targetType: "user", targetId: "admin-1", metadataJson: "{}", createdAt: T0, ...values });

async function list(input: object = {}) {
  const { status, body } = await callRpc({ handler, context: testContext({ db, actor: ADMIN }), path: "admin/audit/list", input });
  expect(status, JSON.stringify(body)).toBe(200);
  return body as unknown as AdminAuditListView;
}

const ids = async (input: object) => (await list(input)).events.map((event) => event.id);

describe("admin.audit.list", () => {
  it("shows newest first, 50 a page, and no metadata", async () => {
    for (let n = 0; n < 51; n += 1) await write(`e${String(n).padStart(2, "0")}`, { createdAt: T0 + n, metadataJson: "{\"secret\":\"value\"}" });
    const first = await list();
    expect(first).toMatchObject({ page: 1, pageCount: 2, total: 51 });
    expect(first.events).toHaveLength(50);
    expect(first.events[0]!.id).toBe("e50");
    expect(JSON.stringify(first)).not.toMatch(/secret|metadata/);
    expect(await ids({ page: 2 })).toEqual(["e00"]);
    expect(await ids({ page: 3 })).toEqual([]);
  });

  it("filters by action, actor, target and both together", async () => {
    await insertTestUser({ db, id: "other" });
    await write("e1");
    await write("e2", { action: "course.publish", targetType: "course", targetId: "c1", createdAt: T0 + 1 });
    await write("e3", { actorId: "other", action: "course.publish", targetType: "course", targetId: "c2", createdAt: T0 + 2 });
    await write("e4", { action: "certificate.fixName", targetType: "certificate", targetId: "c1", createdAt: T0 + 3 });
    expect(await ids({ action: "course.publish" })).toEqual(["e3", "e2"]);
    expect(await ids({ action: "certificate.fixName" })).toEqual(["e4"]);
    expect(await ids({ actorId: "other" })).toEqual(["e3"]);
    expect(await ids({ targetType: "course" })).toEqual(["e3", "e2"]);
    expect(await ids({ targetType: "course", targetId: "c1" })).toEqual(["e2"]);
    expect(await ids({ action: "course.publish", actorId: "admin-1" })).toEqual(["e2"]);
  });

  it("the dates are whole Cambodia days, the last one included", async () => {
    // 23 Dec in Cambodia (UTC+7) runs from 17:00 UTC on the 22nd to 17:00 UTC on the 23rd.
    const start = Date.parse("2026-12-22T17:00:00Z");
    const day = 86_400_000;
    await write("before", { createdAt: start - 1 });
    await write("first", { createdAt: start });
    await write("last", { createdAt: start + day - 1 });
    await write("after", { createdAt: start + day });
    expect(await ids({ from: "2026-12-23", to: "2026-12-23" })).toEqual(["last", "first"]);
    expect(await ids({ from: "2026-12-23" })).toEqual(["after", "last", "first"]);
    expect(await ids({ to: "2026-12-22" })).toEqual(["before"]);
  });

  it("names the actor while the account exists; a deleted one and the owner's script are told apart", async () => {
    await insertTestUser({ db, id: "author-x" });
    await db.insert(authorProfiles).values({ userId: "author-x", publicName: "Dara Sok", publicNameKey: "darasok", updatedAt: 1 });
    await insertTestUser({ db, id: "leaver" });
    await write("author", { actorId: "author-x", createdAt: T0 + 4 });
    await write("admin", { createdAt: T0 + 3 });
    await write("left", { actorId: "leaver", targetId: "leaver", createdAt: T0 + 2 });
    await write("script", { actorId: null, action: "admin.grant", createdAt: T0 + 1 });
    await write("gone", { actorId: "never-there", createdAt: T0 });
    await forgetUserInAuditStatement({ db, userId: "leaver" });
    await db.delete(user).where(eq(user.id, "leaver"));
    const { events } = await list();
    expect(events.map((event) => event.actor)).toEqual([
      { kind: "account", userId: "author-x", email: "author-x@example.com", publicName: "Dara Sok" },
      { kind: "account", userId: "admin-1", email: "admin-1@example.com", publicName: null },
      { kind: "deleted" },
      { kind: "script" },
      { kind: "deleted" },
    ]);
    expect(events[2]).toMatchObject({ targetId: "deleted-user", canOpenTarget: false });
  });

  it("says which user and course targets the admin pages can open", async () => {
    const live = await buildLearnerCourse({ db, key: "audit-live" });
    const draft = await buildLearnerCourse({ db, key: "audit-draft", publish: false });
    await db.delete(auditEvents);
    const targets = [["user", "admin-1", true], ["user", "gone", false], ["course", live.courseId, true], ["course", draft.courseId, false], ["course", "gone", false], ["certificate", live.courseId, false]] as const;
    for (const [index, [targetType, targetId]] of targets.entries()) await write(`e${index}`, { targetType, targetId, createdAt: T0 - index });
    expect((await list()).events.map((event) => event.canOpenTarget)).toEqual(targets.map(([, , canOpen]) => canOpen));
  });

  it("refuses unknown filters and dates, and everyone who isn't admin", async () => {
    const call = (actor: Actor, input: object = {}) => callRpc({ handler, context: testContext({ db, actor }), path: "admin/audit/list", input });
    for (const input of [{ action: "nope" }, { targetType: "nope" }, { from: "2026-02-30" }, { from: "yesterday" }, { from: "2026-12-23", to: "2026-12-22" }, { page: 0 }]) {
      expect((await call(ADMIN, input)).status, JSON.stringify(input)).toBe(400);
    }
    expect((await call({ kind: "visitor" })).status).toBe(401);
    const author: Actor = { kind: "user", userId: TEST_AUTHOR_ID, emailVerified: true, isAdmin: false, isAuthor: true };
    for (const actor of [author, await newLearner({ db, id: "learner" })]) expect((await call(actor)).status).toBe(403);
  });

  it("the script's actions are in the list the menu is built from", () => {
    expect(AUDIT_ACTIONS).toEqual(expect.arrayContaining([...SCRIPT_AUDIT_ACTIONS]));
  });
});
