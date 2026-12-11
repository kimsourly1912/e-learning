import * as v from "valibot";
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

  it("a run whose lease ran out can't record its result over the run that took over", async () => {
    let releaseFirst!: (outcome: "fail" | "succeed") => void;
    let releaseSecond!: () => void;
    let started = 0;

    // The first run takes the job with a 1-second lease and then hangs.
    const first = runJob({
      db,
      name: "test:fenced",
      runKey: "k1",
      now: NOW,
      leaseMs: 1000,
      run: () => new Promise<void>((resolve, reject) => {
        started += 1;
        releaseFirst = (outcome) => (outcome === "fail" ? reject(new Error("late failure")) : resolve());
      }),
    });
    await vi.waitFor(() => expect(started).toBe(1));

    // Its lease runs out; a second run takes over and is still working.
    const second = runJob({
      db,
      name: "test:fenced",
      runKey: "k2",
      now: NOW + 1001,
      run: () => new Promise<void>((resolve) => { started += 1; releaseSecond = resolve; }),
    });
    await vi.waitFor(() => expect(started).toBe(2));
    const secondLock = (await getJobRun({ db, name: "test:fenced" }))?.lockUntil;

    // The first run now fails: the second run's lock and record stay untouched.
    releaseFirst("fail");
    await expect(first).rejects.toThrow("late failure");
    let row = await getJobRun({ db, name: "test:fenced" });
    expect(row?.lockUntil).toBe(secondLock);
    expect(row?.lastError).toBeNull();

    releaseSecond();
    await second;
    row = await getJobRun({ db, name: "test:fenced" });
    expect(row).toMatchObject({ lockUntil: null, lastSuccessKey: "k2" });
  });

  it("a late success can't mark its key done for the run that took over", async () => {
    let releaseFirst!: () => void;
    let started = 0;
    const first = runJob({
      db,
      name: "test:fenced",
      runKey: "k1",
      now: NOW,
      leaseMs: 1000,
      run: () => new Promise<void>((resolve) => { started += 1; releaseFirst = resolve; }),
    });
    await vi.waitFor(() => expect(started).toBe(1));
    const second = runJob({ db, name: "test:fenced", runKey: "k2", now: NOW + 1001, run: () => new Promise<void>(() => { started += 1; }) });
    void second;
    await vi.waitFor(() => expect(started).toBe(2));

    releaseFirst();
    await first;
    const row = await getJobRun({ db, name: "test:fenced" });
    expect(row?.lastSuccessKey).toBeNull();
    expect(row?.lockUntil).not.toBeNull();
  });

  it("a failed run stores only the failing field paths of a Valibot error", async () => {
    const failing = runJob({
      db,
      name: "test:valibot",
      now: NOW,
      run: async () => { v.parse(v.object({ to: v.pipe(v.string(), v.email()) }), { to: "dara@example" }); },
    });
    await expect(failing).rejects.toThrow();
    const row = await getJobRun({ db, name: "test:valibot" });
    expect(row?.lastError).toBe("VALIDATION_FAILED at to");
  });
});
