import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { jobRuns } from "#server/db/schema";
import { listAuditEventsForTarget } from "#server/features/audit/audit.repository";
import { auditEventStatement } from "#server/features/audit/audit.service";
import { createTestDb } from "#server/testing/db";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

const event = {
  actorId: "user-1",
  action: "course.publish",
  targetType: "course",
  targetId: "course-1",
  metadata: { fromStatus: "draft" },
  requestId: "req-1",
  now: 1000,
} as const;

describe("auditEventStatement", () => {
  it("is written with its batch", async () => {
    await runBatch({ db, steps: [{ statement: auditEventStatement({ db, ...event }) }] });
    const rows = await listAuditEventsForTarget({ db, targetId: "course-1" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: "user-1", action: "course.publish", requestId: "req-1", createdAt: 1000 });
    expect(JSON.parse(rows[0]!.metadataJson)).toEqual({ fromStatus: "draft" });
  });

  it("is rolled back with its batch", async () => {
    const run = runBatch({
      db,
      steps: [
        { statement: auditEventStatement({ db, ...event }) },
        { statement: db.update(jobRuns).set({ lockUntil: 1 }).where(eq(jobRuns.name, "missing")), expectRows: 1 },
      ],
    });
    await expect(run).rejects.toSatisfy(isBatchGuardError);
    expect(await listAuditEventsForTarget({ db, targetId: "course-1" })).toHaveLength(0);
  });
});
