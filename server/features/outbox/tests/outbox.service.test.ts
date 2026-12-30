import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { jobRuns } from "#server/db/schema";
import { accountEmailCounts, outboxMessages } from "#server/db/schema/outbox";
import { getOutboxMessage } from "#server/features/outbox/outbox.repository";
import { OUTBOX_MAX_ATTEMPTS } from "#server/features/outbox/outbox.rules";
import { deleteOldOutboxMessages, deliverOutbox, outboxEmailsToStatement, outboxMessageStatement, queueAccountEmail } from "#server/features/outbox/outbox.service";
import type { OutboxMessage, OutboxSenders } from "#server/features/outbox/outbox.types";
import { createTestDb } from "#server/testing/db";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";

let db: Db;
const NOW = Date.parse("2026-12-11T10:00:00Z");
const mail: OutboxMessage = {
  kind: "email",
  payload: { to: "learner@example.com", subject: "Verify your email", text: "https://example.com/verify?token=secret" },
};

function fakeSenders() {
  return {
    email: vi.fn<OutboxSenders["email"]>(async () => {}),
    r2Delete: vi.fn<OutboxSenders["r2Delete"]>(async () => {}),
  };
}

beforeEach(async () => {
  ({ db } = await createTestDb());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

async function writeMessage(message: OutboxMessage = mail) {
  const { id, statement } = outboxMessageStatement({ db, message, now: NOW });
  await runBatch({ db, steps: [{ statement }] });
  return id;
}

describe("outbox", () => {
  it("sends no mail when the batch fails", async () => {
    await db.insert(jobRuns).values({ name: "a" });
    const { id, statement } = outboxMessageStatement({ db, message: mail, now: NOW });
    const failing = runBatch({
      db,
      steps: [
        { statement },
        // A change whose guard fails: the whole batch, outbox row included, rolls back.
        { statement: db.update(jobRuns).set({ lockUntil: 1 }).where(eq(jobRuns.name, "missing")), expectRows: 1 },
      ],
    });
    await expect(failing).rejects.toSatisfy(isBatchGuardError);

    expect(await getOutboxMessage({ db, id })).toBeUndefined();
    const senders = fakeSenders();
    expect(await deliverOutbox({ db, senders, now: NOW })).toEqual({ sent: 0, failed: 0, skipped: 0 });
    expect(senders.email).not.toHaveBeenCalled();
  });

  it("sends a committed message once", async () => {
    const id = await writeMessage();
    const senders = fakeSenders();

    expect(await deliverOutbox({ db, senders, now: NOW, ids: [id] })).toMatchObject({ sent: 1 });
    expect(await deliverOutbox({ db, senders, now: NOW + 60_000 })).toMatchObject({ sent: 0 });
    expect(senders.email).toHaveBeenCalledTimes(1);
    expect(senders.email).toHaveBeenCalledWith(mail.payload);
    expect((await getOutboxMessage({ db, id }))?.status).toBe("sent");
  });

  it("delivers r2 deletes", async () => {
    await writeMessage({ kind: "r2_delete", payload: { key: "certificates/abc.pdf" } });
    const senders = fakeSenders();
    await deliverOutbox({ db, senders, now: NOW });
    expect(senders.r2Delete).toHaveBeenCalledWith({ key: "certificates/abc.pdf" });
  });

  it("only the given ids when ids are passed", async () => {
    const first = await writeMessage();
    await writeMessage();
    const senders = fakeSenders();
    expect(await deliverOutbox({ db, senders, now: NOW, ids: [first] })).toMatchObject({ sent: 1 });
    expect(await deliverOutbox({ db, senders, now: NOW, ids: [] })).toMatchObject({ sent: 0 });
  });

  it("two deliveries at once send a message once", async () => {
    await writeMessage();
    let release!: () => void;
    const slow = fakeSenders();
    slow.email.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    const first = deliverOutbox({ db, senders: slow, now: NOW });
    await vi.waitFor(() => expect(slow.email).toHaveBeenCalledTimes(1));

    const other = fakeSenders();
    expect(await deliverOutbox({ db, senders: other, now: NOW })).toMatchObject({ sent: 0 });
    expect(other.email).not.toHaveBeenCalled();
    release();
    expect(await first).toMatchObject({ sent: 1 });
  });

  it("two deliveries that list the same message at once send it once (the claim guard)", async () => {
    await writeMessage();
    const senders = fakeSenders();
    // Both deliveries read the due list before either claims, so only the guarded claim can stop
    // the second one.
    const results = await Promise.all([
      deliverOutbox({ db, senders, now: NOW }),
      deliverOutbox({ db, senders, now: NOW }),
    ]);
    expect(senders.email).toHaveBeenCalledTimes(1);
    expect(results.map((result) => result.sent).sort()).toEqual([0, 1]);
    expect(results.map((result) => result.skipped).sort()).toEqual([0, 1]);
  });

  it("a delivery whose lease ran out cannot undo a message another delivery sent", async () => {
    const id = await writeMessage();
    let fail!: (error: Error) => void;
    const slow = fakeSenders();
    slow.email.mockImplementation(() => new Promise<void>((_, reject) => { fail = reject; }));
    const first = deliverOutbox({ db, senders: slow, now: NOW });
    await vi.waitFor(() => expect(slow.email).toHaveBeenCalledTimes(1));

    // The first delivery's 2-minute lease runs out; a later one takes the message over and sends it.
    const other = fakeSenders();
    expect(await deliverOutbox({ db, senders: other, now: NOW + 3 * 60_000 })).toMatchObject({ sent: 1 });

    // The first send now fails. Its write must change nothing: the message stays sent.
    fail(new Error("provider timeout"));
    expect(await first).toMatchObject({ failed: 1 });
    expect(await getOutboxMessage({ db, id })).toMatchObject({ status: "sent", attempts: 0, lastError: null, lockUntil: null });
  });

  it("a send that takes too long counts as failed and is retried later", async () => {
    const id = await writeMessage();
    const hanging = fakeSenders();
    hanging.email.mockImplementation(() => new Promise<void>(() => {}));
    expect(await deliverOutbox({ db, senders: hanging, now: NOW, sendTimeoutMs: 10 })).toMatchObject({ failed: 1 });
    expect(await getOutboxMessage({ db, id })).toMatchObject({
      status: "pending",
      attempts: 1,
      lastError: "OUTBOX_SEND_TIMEOUT",
      lockUntil: null,
    });
  });

  it("a failed send backs off, is retried and finally marked dead", async () => {
    const id = await writeMessage();
    const failing = fakeSenders();
    failing.email.mockRejectedValue(new Error("EMAIL_SENDER_NOT_CONFIGURED"));

    expect(await deliverOutbox({ db, senders: failing, now: NOW })).toMatchObject({ failed: 1 });
    let row = await getOutboxMessage({ db, id });
    expect(row).toMatchObject({ status: "pending", attempts: 1, nextAttemptAt: NOW + 60_000, lockUntil: null });

    // Not due yet.
    expect(await deliverOutbox({ db, senders: failing, now: NOW + 59_000 })).toMatchObject({ failed: 0 });

    let now = NOW;
    for (let attempt = 2; attempt <= OUTBOX_MAX_ATTEMPTS; attempt += 1) {
      now = (await getOutboxMessage({ db, id }))!.nextAttemptAt;
      await deliverOutbox({ db, senders: failing, now });
    }
    row = await getOutboxMessage({ db, id });
    expect(row).toMatchObject({ status: "dead", attempts: OUTBOX_MAX_ATTEMPTS });
    expect(await deliverOutbox({ db, senders: failing, now: now + 365 * 24 * 3600_000 })).toMatchObject({ failed: 0 });
  });

  it("a bad payload fails delivery instead of sending", async () => {
    const id = await writeMessage({ kind: "email", payload: { to: "not-an-email", subject: "x", text: "" } });
    const senders = fakeSenders();
    expect(await deliverOutbox({ db, senders, now: NOW })).toMatchObject({ failed: 1 });
    expect(senders.email).not.toHaveBeenCalled();
    expect((await getOutboxMessage({ db, id }))?.status).toBe("pending");
  });
});

describe("account emails to one address", () => {
  const queue = (options: { to?: string; now?: number } = {}) => {
    const { to = "learner@example.com", now = NOW } = options;
    return queueAccountEmail({ db, payload: { to, subject: "Verify your email", text: "link" }, now });
  };

  it("at most five are queued a Cambodia day, also when asked for at once and in another spelling", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const spellings = ["learner@example.com", " Learner@Example.com "];
    const ids = await Promise.all(Array.from({ length: 8 }, (_, index) => queue({ to: spellings[index % 2] })));
    expect(ids.filter((id) => id !== null)).toHaveLength(5);
    expect(await db.$count(outboxMessages)).toBe(5);
    expect(await queue({ to: "other@example.com" })).not.toBeNull();
    // 17:00 UTC is midnight in Cambodia.
    expect(await queue({ now: Date.parse("2026-12-11T16:59:59Z") })).toBeNull();
    expect(await queue({ now: Date.parse("2026-12-11T17:00:00Z") })).not.toBeNull();
  });

  it("deleting the account's messages doesn't start the count again; the daily cleanup drops past days", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    for (let index = 0; index < 5; index += 1) await queue();
    await runBatch({ db, steps: [{ statement: outboxEmailsToStatement({ db, email: "learner@example.com" }) }] });
    expect(await db.$count(outboxMessages)).toBe(0);
    expect(await queue()).toBeNull();

    await deleteOldOutboxMessages({ db, now: NOW });
    expect(await db.$count(accountEmailCounts)).toBe(1);
    await deleteOldOutboxMessages({ db, now: NOW + 24 * 60 * 60 * 1000 });
    expect(await db.$count(accountEmailCounts)).toBe(0);
  });
});
