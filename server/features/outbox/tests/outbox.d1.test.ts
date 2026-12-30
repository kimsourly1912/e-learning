// The Worker's driver: the count and the message are one batch, and its guard reads the rows a conditional upsert changed.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { outboxMessages } from "#server/db/schema/outbox";
import { queueAccountEmail } from "#server/features/outbox";
import { createLocalD1Db } from "#server/testing/d1";
import type { Db } from "#server/utils/db";

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("account emails on local D1", { timeout: 60_000 }, () => {
  it("at most five a day are queued to one address, also when asked for at once", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const payload = { to: "learner@example.com", subject: "Verify your email", text: "link" };
    const now = Date.parse("2026-12-11T09:00:00Z");
    const ids = await Promise.all(Array.from({ length: 7 }, () => queueAccountEmail({ db, payload, now })));
    expect(ids.filter((id) => id !== null)).toHaveLength(5);
    expect(await db.$count(outboxMessages)).toBe(5);
  });
});
