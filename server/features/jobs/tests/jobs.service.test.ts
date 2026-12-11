import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { getJobRun } from "#server/features/jobs/jobs.repository";
import { runJob } from "#server/features/jobs/jobs.service";

let db: Db;
const NOW = Date.parse("2026-12-13T17:00:00Z");

beforeEach(async () => {
  ({ db } = await createTestDb());
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runJob", () => {
  it("run twice with the same key changes things once", async () => {
    let changes = 0;
    const options = { db, name: "test:weekly", runKey: "2026-12-14", now: NOW, run: async () => { changes += 1; } };

    expect(await runJob(options)).toEqual({ status: "ran" });
    expect(await runJob({ ...options, now: NOW + 60_000 })).toEqual({ status: "skipped" });
    expect(changes).toBe(1);

    const row = await getJobRun({ db, name: "test:weekly" });
    expect(row?.lastSuccessKey).toBe("2026-12-14");
    expect(row?.lockUntil).toBeNull();
  });

  it("a new key runs again", async () => {
    let changes = 0;
    const run = async () => { changes += 1; };
    await runJob({ db, name: "test:weekly", runKey: "2026-12-14", now: NOW, run });
    await runJob({ db, name: "test:weekly", runKey: "2026-12-21", now: NOW, run });
    expect(changes).toBe(2);
  });

  it("never runs twice at once, even without a key", async () => {
    let changes = 0;
    let release!: () => void;
    const first = runJob({
      db,
      name: "test:always",
      now: NOW,
      run: () => new Promise<void>((resolve) => { changes += 1; release = resolve; }),
    });
    // Let the first run take the lock before the second tries.
    await vi.waitFor(() => expect(changes).toBe(1));
    const second = await runJob({ db, name: "test:always", now: NOW + 1000, run: async () => { changes += 1; } });
    expect(second).toEqual({ status: "skipped" });
    release();
    await first;
    expect(changes).toBe(1);

    // Once the first run is done, a run without a key goes ahead again.
    await runJob({ db, name: "test:always", now: NOW + 2000, run: async () => { changes += 1; } });
    expect(changes).toBe(2);
  });

  it("an expired lock can be taken over", async () => {
    let changes = 0;
    const stuck = runJob({ db, name: "test:stuck", now: NOW, leaseMs: 1000, run: () => new Promise<void>(() => { changes += 1; }) });
    void stuck;
    await vi.waitFor(() => expect(changes).toBe(1));
    await runJob({ db, name: "test:stuck", now: NOW + 1001, run: async () => { changes += 1; } });
    expect(changes).toBe(2);
  });

  it("a failed run is recorded, releases the lock and is retried with the same key", async () => {
    const failing = runJob({
      db,
      name: "test:weekly",
      runKey: "2026-12-14",
      now: NOW,
      run: async () => { throw new Error("boom"); },
    });
    await expect(failing).rejects.toThrow("boom");

    const row = await getJobRun({ db, name: "test:weekly" });
    expect(row?.lastError).toBe("boom");
    expect(row?.lockUntil).toBeNull();
    expect(row?.lastSuccessKey).toBeNull();

    const retry = await runJob({ db, name: "test:weekly", runKey: "2026-12-14", now: NOW, run: async () => {} });
    expect(retry).toEqual({ status: "ran" });
  });
});
