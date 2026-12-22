import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { auditEvents, jobRuns, outboxMessages } from "#server/db/schema";
import { createLocalD1Db } from "#server/testing/d1";
import { createTestDb } from "#server/testing/db";
import { guardStatement, isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";

// The guard tests run on SQLite (libsql) and on local D1. drizzle's D1 batch is separate code with its
// own bugs (see guardStatement), so passing on SQLite alone proves nothing for the Worker.
const drivers = [
  { name: "SQLite", open: async () => ({ ...(await createTestDb()), dispose: async () => {} }) },
  { name: "local D1", open: createLocalD1Db },
];

describe.each(drivers)("runBatch guards on $name", ({ open }) => {
  let db: Db;
  let dispose: () => Promise<void>;

  beforeAll(async () => {
    ({ db, dispose } = await open());
  }, 60_000);

  afterAll(async () => {
    await dispose();
  });

  beforeEach(async () => {
    await db.delete(jobRuns);
    await db.insert(jobRuns).values({ name: "a" });
  });

  interface SetLockStatementOptions {
    name: string;
    lockUntil: number;
  }

  function setLockStatement(options: SetLockStatementOptions) {
    const { name, lockUntil } = options;
    return db.update(jobRuns).set({ lockUntil }).where(eq(jobRuns.name, name));
  }

  async function lockOf(name: string) {
    const row = await db.select().from(jobRuns).where(eq(jobRuns.name, name)).get();
    return row?.lockUntil ?? null;
  }

  it("commits when every guard holds", async () => {
    await runBatch({ db, steps: [{ statement: setLockStatement({ name: "a", lockUntil: 10 }), expectRows: 1 }] });
    expect(await lockOf("a")).toBe(10);
  });

  it("rolls back every statement when a guard fails", async () => {
    const run = runBatch({
      db,
      steps: [
        { statement: setLockStatement({ name: "a", lockUntil: 10 }), expectRows: 1 },
        // Matches no row, so the guard after it fails and the first update is undone.
        { statement: setLockStatement({ name: "missing", lockUntil: 20 }), expectRows: 1 },
      ],
    });
    await expect(run).rejects.toSatisfy(isBatchGuardError);
    expect(await lockOf("a")).toBeNull();
  });

  it("checks zero-row expectations too", async () => {
    await runBatch({ db, steps: [{ statement: setLockStatement({ name: "missing", lockUntil: 20 }), expectRows: 0 }] });
    const run = runBatch({ db, steps: [{ statement: setLockStatement({ name: "a", lockUntil: 20 }), expectRows: 0 }] });
    await expect(run).rejects.toSatisfy(isBatchGuardError);
    expect(await lockOf("a")).toBeNull();
  });

  it("a step without expectRows is not guarded", async () => {
    await runBatch({ db, steps: [{ statement: setLockStatement({ name: "missing", lockUntil: 20 }) }] });
  });

  it("other errors are not reported as guard failures", async () => {
    const run = runBatch({ db, steps: [{ statement: db.insert(jobRuns).values({ name: "a" }) }] });
    await expect(run).rejects.not.toSatisfy(isBatchGuardError);
  });

  it("the batch_guard view keeps no rows", async () => {
    await runBatch({ db, steps: [{ statement: setLockStatement({ name: "a", lockUntil: 10 }), expectRows: 1 }] });
    const rows = await db.all(sql`SELECT * FROM batch_guard`);
    expect(rows).toHaveLength(1); // the view's single constant row, nothing inserted
  });
});

describe("guardStatement", () => {
  it("has no bound parameters (drizzle's D1 batch crashes on raw statements with them)", async () => {
    const { db } = await createTestDb();
    expect(guardStatement({ db, expectRows: 1 }).getQuery().params).toEqual([]);
  });

  it("refuses a count that is not a whole number", async () => {
    const { db } = await createTestDb();
    expect(() => guardStatement({ db, expectRows: 1.5 })).toThrow();
    expect(() => guardStatement({ db, expectRows: -1 })).toThrow();
  });
});

describe("platform table constraints", () => {
  let db: Db;

  beforeEach(async () => {
    ({ db } = await createTestDb());
  });

  const outboxRow = {
    id: "o1",
    kind: "email" as const,
    payloadJson: "{}",
    nextAttemptAt: 0,
    createdAt: 0,
  };

  it("outbox refuses an unknown kind", async () => {
    await expect(db.run(sql`INSERT INTO outbox_messages (id, kind, payload_json, next_attempt_at, created_at)
      VALUES ('o1', 'sms', '{}', 0, 0)`)).rejects.toThrow();
  });

  it("outbox refuses an unknown status", async () => {
    await expect(db.run(sql`INSERT INTO outbox_messages (id, kind, payload_json, status, next_attempt_at, created_at)
      VALUES ('o1', 'email', '{}', 'lost', 0, 0)`)).rejects.toThrow();
  });

  it("outbox refuses bad JSON", async () => {
    await expect(db.insert(outboxMessages).values({ ...outboxRow, payloadJson: "{oops" })).rejects.toThrow();
  });

  it("outbox refuses sent without sent_at, and sent_at without sent", async () => {
    await expect(db.insert(outboxMessages).values({ ...outboxRow, status: "sent" })).rejects.toThrow();
    await expect(db.insert(outboxMessages).values({ ...outboxRow, sentAt: 1 })).rejects.toThrow();
    await db.insert(outboxMessages).values({ ...outboxRow, status: "sent", sentAt: 1 });
  });

  it("audit events refuse bad metadata JSON", async () => {
    const row = { id: "a1", action: "x", targetType: "course", targetId: "c1", createdAt: 0 };
    await expect(db.insert(auditEvents).values({ ...row, metadataJson: "nope" })).rejects.toThrow();
    await db.insert(auditEvents).values(row);
  });
});
