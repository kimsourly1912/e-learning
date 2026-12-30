// The daily cleanup job's service on SQLite built from the real migrations, with an in-memory file store that lists in
// small pages (so the sweeps cross page boundaries).
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { session, user, verification } from "#server/db/schema/auth";
import { courses, lessons } from "#server/db/schema/courses";
import { deviceGrants } from "#server/db/schema/device-grants";
import { outboxMessages } from "#server/db/schema/outbox";
import { issueCertificate, T0 } from "#server/features/certificates/tests/fixtures";
import { runDailyCleanup } from "#server/features/cleanup";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";

const DAY = 24 * 60 * 60 * 1000;
const NOW = T0 + 60 * DAY;

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

interface AddSessionOptions {
  id: string;
  expiresAt: number;
  absoluteExpiresAt: number;
}

function addSession(options: AddSessionOptions) {
  const { id, expiresAt, absoluteExpiresAt } = options;
  return db.insert(session).values({
    id,
    token: `token-${id}`,
    userId: "cleanup-user",
    expiresAt: new Date(expiresAt),
    absoluteExpiresAt: new Date(absoluteExpiresAt),
    createdAt: new Date(T0),
    updatedAt: new Date(T0),
  });
}

interface AddMessageOptions {
  id: string;
  values: { status: "pending" | "sent" | "dead"; createdAt: number; sentAt?: number };
}

function addMessage(options: AddMessageOptions) {
  const { id, values } = options;
  return db.insert(outboxMessages).values({
    id,
    kind: "r2_delete",
    payloadJson: JSON.stringify({ key: "x" }),
    status: values.status,
    sentAt: values.sentAt ?? null,
    nextAttemptAt: values.createdAt,
    createdAt: values.createdAt,
  });
}

async function ids<T extends { id: string }>(rows: Promise<T[]>) {
  return (await rows).map((row) => row.id).sort();
}

describe("daily cleanup", () => {
  it("deletes expired sessions and verification tokens, and keeps live ones", async () => {
    await insertTestUser({ db, id: "cleanup-user", emailVerified: true });
    await addSession({ id: "live", expiresAt: NOW + DAY, absoluteExpiresAt: NOW + 10 * DAY });
    await addSession({ id: "idle-ended", expiresAt: NOW - 1, absoluteExpiresAt: NOW + 10 * DAY });
    await addSession({ id: "absolute-ended", expiresAt: NOW + DAY, absoluteExpiresAt: NOW });
    const token = { identifier: "x", value: "v", createdAt: new Date(T0), updatedAt: new Date(T0) };
    await db.insert(verification).values([
      { ...token, id: "fresh", expiresAt: new Date(NOW + 1) },
      { ...token, id: "expired", expiresAt: new Date(NOW - 1) },
    ]);

    await runDailyCleanup({ db, files: createMemoryFileStore().store, now: NOW });
    expect(await ids(db.select({ id: session.id }).from(session).all())).toEqual(["live"]);
    expect(await ids(db.select({ id: verification.id }).from(verification).all())).toEqual(["fresh"]);
  });

  it("deletes accounts nobody verified and logs how many, never an address (decision 0091)", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await insertTestUser({ db, id: "unverified" });
    await insertTestUser({ db, id: "verified", emailVerified: true });
    const result = await runDailyCleanup({ db, files: createMemoryFileStore().store, now: Date.now() + DAY });
    expect(result).toMatchObject({ unverifiedAccountsDeleted: 1, unverifiedAccountsSkipped: 0 });
    expect(await ids(db.select({ id: user.id }).from(user).all())).not.toContain("unverified");
    const logged = JSON.stringify([...log.mock.calls, ...info.mock.calls]);
    expect(logged).toContain("unverifiedAccountsDeleted");
    expect(logged).not.toContain("@example.com");
  });

  it("deletes sent outbox rows after 7 days and dead ones after 30, and never a pending one", async () => {
    await addMessage({ id: "sent-old", values: { status: "sent", createdAt: NOW - 8 * DAY, sentAt: NOW - 7 * DAY } });
    await addMessage({
      id: "sent-recent",
      values: { status: "sent", createdAt: NOW - 8 * DAY, sentAt: NOW - 7 * DAY + 1 },
    });
    await addMessage({ id: "dead-old", values: { status: "dead", createdAt: NOW - 30 * DAY } });
    await addMessage({ id: "dead-recent", values: { status: "dead", createdAt: NOW - 30 * DAY + 1 } });
    await addMessage({ id: "pending-old", values: { status: "pending", createdAt: NOW - 90 * DAY } });

    await runDailyCleanup({ db, files: createMemoryFileStore().store, now: NOW });
    expect(await ids(db.select({ id: outboxMessages.id }).from(outboxMessages).all())).toEqual(["dead-recent", "pending-old", "sent-recent"]);
  });

  it("deletes device grants a day after their token, or a code never collected, expired (M26)", async () => {
    await insertTestUser({ db, id: "cleanup-user", emailVerified: true });
    const grant = (id: string) => ({ id, deviceCodeHash: `hash-${id}`, userCode: "BCDFGHJK", createdIpHash: "ip", createdAt: T0 });
    const approved = { approvedBy: "cleanup-user", codeExpiresAt: NOW - 3 * DAY };
    await db.insert(deviceGrants).values([
      { ...grant("waiting"), status: "pending", codeExpiresAt: NOW + 1 },
      { ...grant("denied-recent"), status: "denied", codeExpiresAt: NOW - DAY + 1 },
      { ...grant("denied-old"), status: "denied", codeExpiresAt: NOW - DAY },
      { ...grant("expired-old"), status: "expired", codeExpiresAt: NOW - DAY },
      { ...grant("used-recent"), ...approved, status: "used", uploadTokenHash: "t1", tokenExpiresAt: NOW - DAY + 1 },
      { ...grant("used-old"), ...approved, status: "used", uploadTokenHash: "t2", tokenExpiresAt: NOW - DAY },
      { ...grant("never-collected-old"), ...approved, status: "approved" },
    ]);
    await runDailyCleanup({ db, files: createMemoryFileStore().store, now: NOW });
    expect(await ids(db.select({ id: deviceGrants.id }).from(deviceGrants).all())).toEqual(["denied-recent", "used-recent", "waiting"]);
  });

  it("deletes cached PDFs of certificates that no longer exist, and keeps live ones and keys it never writes", async () => {
    const { certificate } = await issueCertificate({ db, key: "cleanup-pdf", userId: "cleanup-learner" });
    const { store, files } = createMemoryFileStore({ pageSize: 2 });
    const pdf = new Uint8Array([1]);
    const keep = [`certificates/${certificate.id}.pdf`, "certificates/notes.txt"];
    const stale = ["certificates/AAAAAAAAAAAAAAAAAAAAAA.pdf", "certificates/BBBBBBBBBBBBBBBBBBBBBB.pdf", "certificates/CCCCCCCCCCCCCCCCCCCCCC.pdf"];
    for (const key of [...keep, ...stale]) await store.put(key, pdf, "application/pdf");

    const result = await runDailyCleanup({ db, files: store, now: NOW });
    expect(result.stalePdfsDeleted).toBe(3);
    expect([...files.keys()].sort()).toEqual(keep.sort());
  });

  it("deletes uploads nothing saved points at once they are 7 days old, and keeps saved ones, removed lessons' and young ones", async () => {
    const { course } = await issueCertificate({ db, key: "cleanup-files", userId: "cleanup-author-files" });
    const cover = `covers/${course.courseId}/${newId()}.png`;
    const pdf = `lesson-pdfs/${course.documentId}/${newId()}.pdf`;
    const shown = `lesson-images/${course.documentId}/${newId()}.png`;
    const shownWithSize = `lesson-images/${course.documentId}/${newId()}-1600x900.webp`;
    await db.update(courses).set({ coverKey: cover }).where(eq(courses.id, course.courseId));
    await db.update(lessons).set({ pdfKey: pdf, documentBody: `![Shown](/files/${shown})\n\n![Too](/files/${shownWithSize})\n` }).where(eq(lessons.id, course.documentId));
    // Removed after the learner finished it: a removed lesson still owns its files.
    await db.update(lessons).set({ removedAt: T0 }).where(eq(lessons.id, course.documentId));

    const orphans = [
      `covers/${course.courseId}/${newId()}.png`,
      `lesson-pdfs/${course.documentId}/${newId()}.pdf`,
      `lesson-images/${course.documentId}/${newId()}.webp`,
      `lesson-images/${course.documentId}/${newId()}-1600x900.webp`,
      `covers/${course.courseId}/${newId()}-1280x720.webp`,
      `lesson-images/${newId()}/${newId()}.png`,
      `covers/${newId()}/${newId()}.jpg`,
    ];
    const young = `lesson-images/${course.documentId}/${newId()}.png`;
    const foreign = "lesson-images/not-a-uuid/file.png";
    const { store, files } = createMemoryFileStore({ pageSize: 2 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW - 7 * DAY);
    for (const key of [cover, pdf, shown, shownWithSize, foreign, ...orphans]) await store.put(key, new Uint8Array([1]), "image/png");
    vi.setSystemTime(NOW - 7 * DAY + 1);
    await store.put(young, new Uint8Array([1]), "image/png");
    vi.useRealTimers();

    const result = await runDailyCleanup({ db, files: store, now: NOW });
    expect(result.unsavedUploadsDeleted).toBe(orphans.length);
    expect([...files.keys()].sort()).toEqual([cover, pdf, shown, shownWithSize, foreign, young].sort());
  });

  it("runs the other steps when one fails, then fails so the job retries the day", async () => {
    await addMessage({ id: "sent-old", values: { status: "sent", createdAt: NOW - 8 * DAY, sentAt: NOW - 8 * DAY } });
    const { store } = createMemoryFileStore();
    store.list = async () => { throw new Error("R2 is down"); };
    await expect(runDailyCleanup({ db, files: store, now: NOW })).rejects.toThrow("Cleanup steps failed: certificate-pdfs, uploads");
    expect(await db.select().from(outboxMessages).all()).toEqual([]);
  });

  it("is safe to run twice", async () => {
    const { store } = createMemoryFileStore();
    await store.put(`covers/${newId()}/${newId()}.png`, new Uint8Array([1]), "image/png");
    const later = Date.now() + 8 * DAY;
    expect(await runDailyCleanup({ db, files: store, now: later })).toEqual({ stalePdfsDeleted: 0, unsavedUploadsDeleted: 1, unverifiedAccountsDeleted: 0, unverifiedAccountsSkipped: 0 });
    expect(await runDailyCleanup({ db, files: store, now: later })).toEqual({ stalePdfsDeleted: 0, unsavedUploadsDeleted: 0, unverifiedAccountsDeleted: 0, unverifiedAccountsSkipped: 0 });
  });
});
