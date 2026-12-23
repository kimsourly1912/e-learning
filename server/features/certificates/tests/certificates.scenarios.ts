// The certificate tests, written once and run on SQLite (certificates.service.test.ts) and on local D1
// (certificates.d1.test.ts): the typo fix's batch, the name lock's trigger and the unique keys must hold on both drivers.
// Every test uses its own course keys and user ids, so one database can hold them all.
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { authorProfiles } from "#server/db/schema/authors";
import { certificates } from "#server/db/schema/certificates";
import { outboxMessages } from "#server/db/schema/outbox";
import { profiles } from "#server/db/schema/profiles";
import { user } from "#server/db/schema/auth";
import {
  downloadCertificate,
  fixCertificateName,
  listMyCertificates,
  verifyCertificate,
} from "#server/features/certificates";
import { deliverOutbox } from "#server/features/outbox";
import { getMyProfile, updateMyProfile } from "#server/features/profiles";
import { unpublish } from "#server/features/progress/tests/fixtures";
import { createMemoryFileStore } from "#server/testing/files";
import { loadTestFonts } from "#server/testing/fonts";
import type { Db } from "#server/utils/db";
import { isTriggerAbort } from "#server/utils/db-errors";
import { AUTHOR, AUTHOR_ID, errorOf, issueCertificate, newLearner, passAnotherCourse, setNameOf, T0, VISITOR } from "./fixtures";

const HOUR = 60 * 60 * 1000;
const SITE = "https://learn.example";

export function defineCertificateTests(getDb: () => Db) {
  let counter = 0;

  /** A learner with one certificate, "Jhon Smith" (a typo to fix) unless told otherwise. */
  async function issued(name = "Jhon Smith") {
    counter += 1;
    const db = getDb();
    const result = await issueCertificate({ db, key: `cert-course-${counter}`, userId: `cert-learner-${counter}`, name });
    return { db, ...result };
  }

  interface DownloadOptionsOptions {
    db: Db;
    actor: Parameters<typeof downloadCertificate>[0]["actor"];
    id: string;
    files?: ReturnType<typeof createMemoryFileStore>["store"];
    loadFonts?: () => Promise<Awaited<ReturnType<typeof loadTestFonts>>>;
  }

  function downloadOptions(input: DownloadOptionsOptions) {
    const { db, ...options } = input;
    return { db, actor: options.actor, id: options.id, files: options.files ?? createMemoryFileStore().store, loadFonts: options.loadFonts ?? loadTestFonts, siteOrigin: SITE };
  }

  interface FixOptionsOptions {
    db: Db;
    input: { certificateId: string; expectedVersion: number; fullName: string };
    afterCommit?: (ids: string[]) => void;
  }

  function fixOptions(options: FixOptionsOptions) {
    const { db, input, afterCommit = () => {} } = options;
    return { db, actorId: AUTHOR_ID, requestId: "req-1", now: T0 + 5 * HOUR, afterCommit, input };
  }

  // verify

  it("verify shows the course, name, date and status of a certificate, and nothing about the learner", async () => {
    const { db, certificate, course } = await issued();
    const view = await verifyCertificate({ db, id: certificate.id });
    expect(view).toEqual({ status: "valid", fullName: "Jhon Smith", courseTitle: "Intro to SQL", issuedAt: certificate.issuedAt, earnedBy: "exam", courseId: course.courseId, courseTakenDown: false, authorName: null });
    // The course id is public (it is the course's address, decision 0054); the learner and the try are not.
    expect(JSON.stringify(view)).not.toContain(certificate.userId);
    expect(JSON.stringify(view)).not.toContain(certificate.examTryId!);
  });

  it("verify names the course's author by the public name, never the account's (M27)", async () => {
    const { db, certificate, course } = await issued();
    await db.insert(authorProfiles).values({ userId: AUTHOR_ID, publicName: "Dara Teaches", updatedAt: T0 })
      .onConflictDoUpdate({ target: authorProfiles.userId, set: { publicName: "Dara Teaches" } });
    expect(await verifyCertificate({ db, id: certificate.id })).toMatchObject({ authorName: "Dara Teaches" });
    await unpublish({ db, courseId: course.courseId });
    expect(await verifyCertificate({ db, id: certificate.id })).toMatchObject({ authorName: "Dara Teaches", courseId: null });
    await db.delete(authorProfiles).where(eq(authorProfiles.userId, AUTHOR_ID));
  });

  it("verify gives 404 CERTIFICATE_NOT_FOUND for an unknown or mistyped id", async () => {
    const { db, certificate } = await issued();
    for (const id of ["7GqLx2VbN9pRtY4kWm3sZa", "not-an-id", certificate.id.slice(0, 21), certificate.id.toLowerCase().replace(/[A-Z]/g, "x")]) {
      expect(await errorOf(verifyCertificate({ db, id }))).toMatchObject({ code: "CERTIFICATE_NOT_FOUND", status: 404 });
    }
  });

  it("verify stays valid after the course is unpublished, but the course link goes away", async () => {
    const { db, certificate, course } = await issued();
    await unpublish({ db, courseId: course.courseId });
    const view = await verifyCertificate({ db, id: certificate.id });
    expect(view).toMatchObject({ status: "valid", courseTitle: "Intro to SQL", courseId: null });
  });

  it("verify gives 404 once the account is deleted (the certificate goes with it)", async () => {
    const { db, certificate, learner } = await issued();
    await db.delete(user).where(eq(user.id, learner.userId));
    expect(await errorOf(verifyCertificate({ db, id: certificate.id }))).toMatchObject({ code: "CERTIFICATE_NOT_FOUND" });
  });

  // My learning

  it("lists the caller's own certificates, newest first, and nobody else's", async () => {
    const { db, learner, certificate } = await issued();
    const second = await passAnotherCourse({ db, learner, key: `cert-second-${counter}`, now: T0 + HOUR });
    const stranger = await issued("Sok Dara");

    const mine = await listMyCertificates({ db, actor: learner });
    expect(mine.certificates.map((item) => item.id)).toEqual([second.certificate.id, certificate.id]);
    expect(mine.certificates[1]).toEqual({ id: certificate.id, fullName: "Jhon Smith", courseTitle: "Intro to SQL", issuedAt: certificate.issuedAt });
    expect((await listMyCertificates({ db, actor: stranger.learner })).certificates.map((item) => item.id)).toEqual([stranger.certificate.id]);
    expect(await errorOf(listMyCertificates({ db, actor: VISITOR }))).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  // download

  it("builds the owner's PDF once, keeps it in R2 as certificates/<id>.pdf and serves it from there next time", async () => {
    const { db, learner, certificate } = await issued();
    const { store, files } = createMemoryFileStore();
    let fontLoads = 0;
    const loadFonts = async () => {
      fontLoads += 1;
      return loadTestFonts();
    };

    const first = await downloadCertificate(downloadOptions({
      db,
      actor: learner,
      id: certificate.id,
      files: store,
      loadFonts,
    }));
    expect(first.type).toBe("application/pdf");
    expect(first.name).toBe(`certificate-${certificate.id}.pdf`);
    expect(new TextDecoder().decode(new Uint8Array(await first.arrayBuffer()).slice(0, 5))).toBe("%PDF-");
    expect([...files.keys()]).toEqual([`certificates/${certificate.id}.pdf`]);
    expect(fontLoads).toBe(1);

    const second = await downloadCertificate(downloadOptions({
      db,
      actor: learner,
      id: certificate.id,
      files: store,
      loadFonts,
    }));
    expect(Buffer.from(await second.arrayBuffer()).equals(Buffer.from(await first.arrayBuffer()))).toBe(true);
    expect(fontLoads).toBe(1);
  });

  it("another learner can't download your PDF: the same 404 as an unknown id, and nothing is built or cached", async () => {
    const { db, certificate } = await issued();
    const other = await newLearner({ db, id: `cert-other-${counter}` });
    const { store, files } = createMemoryFileStore();
    let fontLoads = 0;
    const loadFonts = async () => {
      fontLoads += 1;
      return loadTestFonts();
    };

    for (const id of [certificate.id, "7GqLx2VbN9pRtY4kWm3sZa"]) {
      expect(await errorOf(downloadCertificate(downloadOptions({ db, actor: other, id, files: store, loadFonts })))).toMatchObject({ code: "CERTIFICATE_NOT_FOUND", status: 404 });
    }
    expect(await errorOf(downloadCertificate(downloadOptions({
      db,
      actor: VISITOR,
      id: certificate.id,
      files: store,
      loadFonts,
    })))).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(fontLoads).toBe(0);
    expect(files.size).toBe(0);
  });

  it("an author is not a special reader: a PDF is still only for its owner", async () => {
    const { db, certificate } = await issued();
    expect(await errorOf(downloadCertificate(downloadOptions({ db, actor: AUTHOR, id: certificate.id })))).toMatchObject({ code: "CERTIFICATE_NOT_FOUND" });
  });

  it("a name fix that lands while the PDF is being built leaves it out of the cache", async () => {
    const { db, learner, certificate } = await issued();
    const { store, files } = createMemoryFileStore();
    const loadFonts = async () => {
      // Between reading the row and storing the PDF, the author fixes the name.
      await fixCertificateName(fixOptions({
        db,
        input: { certificateId: certificate.id, expectedVersion: 1, fullName: "John Smith" },
      }));
      return loadTestFonts();
    };
    const served = await downloadCertificate(downloadOptions({
      db,
      actor: learner,
      id: certificate.id,
      files: store,
      loadFonts,
    }));
    expect(served.type).toBe("application/pdf");
    expect(files.size).toBe(0);
  });

  it("a name fix whose cache delete runs just before the PDF is stored still leaves no stale PDF in R2", async () => {
    const { db, learner, certificate } = await issued();
    const { store, files } = createMemoryFileStore();
    // The worst order: the fix commits and its outbox delete runs (finding nothing) right before the old PDF is stored.
    const racingStore = {
      ...store,
      async put(key: string, body: Uint8Array, contentType: string) {
        let ids: string[] = [];
        await fixCertificateName(fixOptions({
          db,
          input: { certificateId: certificate.id, expectedVersion: 1, fullName: "John Smith" },
          afterCommit: (queued) => { ids = queued; },
        }));
        await deliverOutbox({ db, senders: { email: async () => {}, r2Delete: async ({ key: deleted }) => store.delete(deleted) }, now: T0 + 6 * HOUR, ids });
        await store.put(key, body, contentType);
      },
    };
    await downloadCertificate(downloadOptions({ db, actor: learner, id: certificate.id, files: racingStore }));
    expect(files.size).toBe(0);
  });

  // the author's typo fix

  it("fixName: another author gets 404, the same as a missing certificate, and nothing changes (M27)", async () => {
    const { db, certificate } = await issued();
    const input = { certificateId: certificate.id, expectedVersion: 1, fullName: "Someone Else" };
    expect(await errorOf(fixCertificateName({ ...fixOptions({ db, input }), actorId: "author-2" }))).toMatchObject({ code: "CERTIFICATE_NOT_FOUND", status: 404 });
    const [row] = await db.select().from(certificates).where(eq(certificates.id, certificate.id)).all();
    expect(row).toMatchObject({ fullName: "Jhon Smith", version: 1 });
  });

  it("fixName: the certificate, the profile name, the PDF cache delete and the audit event land together", async () => {
    const { db, learner, certificate } = await issued();
    const queued: string[][] = [];
    const result = await fixCertificateName(fixOptions({
      db,
      input: { certificateId: certificate.id, expectedVersion: 1, fullName: "John Smith" },
      afterCommit: (ids) => queued.push(ids),
    }));
    expect(result).toEqual({ id: certificate.id, fullName: "John Smith", nameCorrectedAt: T0 + 5 * HOUR, version: 2 });

    const [row] = await db.select().from(certificates).where(eq(certificates.id, certificate.id)).all();
    expect(row).toMatchObject({ fullName: "John Smith", nameCorrectedAt: T0 + 5 * HOUR, version: 2, issuedAt: certificate.issuedAt, courseTitle: "Intro to SQL" });
    // The learner's profile follows, so their next certificate doesn't repeat the typo.
    expect((await getMyProfile({ db, userId: learner.userId, now: T0 })).certificateName).toBe("John Smith");

    const messages = await db.select().from(outboxMessages).all();
    const mine = messages.filter((message) => message.payloadJson.includes(certificate.id));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "r2_delete", status: "pending" });
    expect(JSON.parse(mine[0]!.payloadJson)).toEqual({ key: `certificates/${certificate.id}.pdf` });
    expect(queued).toEqual([[mine[0]!.id]]);

    const audits = (await db.select().from(auditEvents).where(eq(auditEvents.targetId, certificate.id)).all());
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "certificate.fixName", actorId: AUTHOR_ID, targetType: "certificate", requestId: "req-1" });
    expect(JSON.parse(audits[0]!.metadataJson)).toEqual({ expectedVersion: 1 });
    expect(audits[0]!.metadataJson).not.toMatch(/Jhon|John|Smith/);
  });

  it("a name fix clears the cached PDF: once the outbox delivers, the next download is built with the new name", async () => {
    const { db, learner, certificate } = await issued();
    const { store, files } = createMemoryFileStore();
    const before = await downloadCertificate(downloadOptions({ db, actor: learner, id: certificate.id, files: store }));
    expect(files.size).toBe(1);

    let ids: string[] = [];
    await fixCertificateName(fixOptions({
      db,
      input: { certificateId: certificate.id, expectedVersion: 1, fullName: "John Smith" },
      afterCommit: (queued) => { ids = queued; },
    }));
    await deliverOutbox({
      db,
      senders: { email: async () => {}, r2Delete: async ({ key }) => store.delete(key) },
      now: T0 + 6 * HOUR,
      ids,
    });
    expect(files.size).toBe(0);

    const after = await downloadCertificate(downloadOptions({ db, actor: learner, id: certificate.id, files: store }));
    expect(Buffer.from(await after.arrayBuffer()).equals(Buffer.from(await before.arrayBuffer()))).toBe(false);
    expect(files.size).toBe(1);
  });

  it("fixName with a stale version gets 409 VERSION_CONFLICT with the current version, and changes nothing", async () => {
    const { db, certificate } = await issued();
    await fixCertificateName(fixOptions({
      db,
      input: { certificateId: certificate.id, expectedVersion: 1, fullName: "John Smith" },
    }));
    const stale = await errorOf(fixCertificateName(fixOptions({
      db,
      input: { certificateId: certificate.id, expectedVersion: 1, fullName: "Jon Smith" },
    })));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: 2 } });
    const [row] = await db.select().from(certificates).where(eq(certificates.id, certificate.id)).all();
    expect(row).toMatchObject({ fullName: "John Smith", version: 2 });
    expect(await db.select().from(auditEvents).where(eq(auditEvents.targetId, certificate.id)).all()).toHaveLength(1);
  });

  it("fixName: the guard holds when two fixes race, so exactly one of them wins", async () => {
    const { db, certificate } = await issued();
    const results = await Promise.allSettled([
      fixCertificateName(fixOptions({
        db,
        input: { certificateId: certificate.id, expectedVersion: 1, fullName: "John Smith" },
      })),
      fixCertificateName(fixOptions({
        db,
        input: { certificateId: certificate.id, expectedVersion: 1, fullName: "Jon Smith" },
      })),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((result) => result.status === "rejected");
    expect((lost as PromiseRejectedResult).reason).toMatchObject({ code: "VERSION_CONFLICT" });
    const [row] = await db.select().from(certificates).where(eq(certificates.id, certificate.id)).all();
    expect(row!.version).toBe(2);
  });

  it("fixName gives 404 for an unknown certificate and changes nothing when the name is the same", async () => {
    const { db, certificate } = await issued();
    expect(await errorOf(fixCertificateName(fixOptions({
      db,
      input: { certificateId: "7GqLx2VbN9pRtY4kWm3sZa", expectedVersion: 1, fullName: "John Smith" },
    })))).toMatchObject({ code: "CERTIFICATE_NOT_FOUND" });
    const same = await fixCertificateName(fixOptions({
      db,
      input: { certificateId: certificate.id, expectedVersion: 1, fullName: "Jhon Smith" },
    }));
    expect(same).toMatchObject({ fullName: "Jhon Smith", version: 1, nameCorrectedAt: null });
    expect(await db.select().from(auditEvents).where(eq(auditEvents.targetId, certificate.id)).all()).toEqual([]);
  });

  it("fixName leaves the learner's other certificates as issued, and a profile name that already differs alone", async () => {
    const { db, learner, certificate } = await issued();
    const second = await passAnotherCourse({ db, learner, key: `cert-second-${counter}`, now: T0 + HOUR });
    await fixCertificateName(fixOptions({
      db,
      input: { certificateId: certificate.id, expectedVersion: 1, fullName: "John Smith" },
    }));

    const [other] = await db.select().from(certificates).where(eq(certificates.id, second.certificate.id)).all();
    expect(other).toMatchObject({ fullName: "Jhon Smith", version: 1, nameCorrectedAt: null });
    // The profile followed the first fix. Fixing the second certificate (still the old typo) must not touch a profile
    // name that no longer equals the old one.
    await fixCertificateName(fixOptions({
      db,
      input: { certificateId: second.certificate.id, expectedVersion: 1, fullName: "Johnny Smith" },
    }));
    const [fixedSecond] = await db.select().from(certificates).where(eq(certificates.id, second.certificate.id)).all();
    expect(fixedSecond).toMatchObject({ fullName: "Johnny Smith", version: 2 });
    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, learner.userId)).all();
    expect(profile).toMatchObject({ certificateName: "John Smith" });
  });

  // the name lock

  it("a learner can change the certificate name until the first certificate, then only the author's fix can", async () => {
    counter += 1;
    const db = getDb();
    const learner = await newLearner({ db, id: `lock-learner-${counter}` });
    await setNameOf({ db, userId: learner.userId, name: "First Try", now: T0 });
    await setNameOf({ db, userId: learner.userId, name: "Second Try", now: T0 });
    expect((await getMyProfile({ db, userId: learner.userId, now: T0 })).certificateName).toBe("Second Try");
  });

  it("after the first certificate, a different name gets 409 CERTIFICATE_NAME_LOCKED and the rest of that save is not kept", async () => {
    const { db, learner } = await issued("Dara Sok");
    const profile = await getMyProfile({ db, userId: learner.userId, now: T0 });
    const refused = await errorOf(updateMyProfile({
      db,
      userId: learner.userId,
      input: { expectedVersion: profile.version, certificateName: "Dara Soc", nickname: "Locked_Nick" },
      now: T0 + 40 * 24 * HOUR,
    }));
    expect(refused).toMatchObject({ code: "CERTIFICATE_NAME_LOCKED", status: 409 });
    expect(await getMyProfile({ db, userId: learner.userId, now: T0 })).toMatchObject({ certificateName: "Dara Sok", nickname: profile.nickname, version: profile.version });
  });

  it("after the first certificate, the same name is accepted, so a profile form that sends it back still saves its other fields", async () => {
    const { db, learner } = await issued("Dara Sok");
    const profile = await getMyProfile({ db, userId: learner.userId, now: T0 });
    const saved = await updateMyProfile({ db, userId: learner.userId, input: { expectedVersion: profile.version, certificateName: "Dara Sok", hideFromLeaderboard: true }, now: T0 });
    expect(saved).toMatchObject({ certificateName: "Dara Sok", hideFromLeaderboard: true });
  });

  it("the lock is per learner: someone without a certificate can still change their name", async () => {
    const { db } = await issued("Dara Sok");
    const free = await newLearner({ db, id: `lock-free-${counter}` });
    await setNameOf({ db, userId: free.userId, name: "Free One", now: T0 });
    await setNameOf({ db, userId: free.userId, name: "Free Two", now: T0 });
    expect((await getMyProfile({ db, userId: free.userId, now: T0 })).certificateName).toBe("Free Two");
  });

  it("the database itself refuses the change, so a save racing the issue can't slip past (trigger profiles_certificate_name_locked)", async () => {
    const { db, learner } = await issued("Dara Sok");
    const raw = await errorOf(db.update(profiles).set({ certificateName: "Sneaky Name" }).where(eq(profiles.userId, learner.userId)) as unknown as Promise<unknown>);
    expect(isTriggerAbort({ error: raw, message: "CERTIFICATE_NAME_LOCKED" })).toBe(true);
    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, learner.userId)).all();
    expect(profile!.certificateName).toBe("Dara Sok");
  });

  it("after the author's fix the lock still holds: the learner can't use the fix to pick another name", async () => {
    const { db, learner } = await issued();
    await fixCertificateName(fixOptions({
      db,
      input: { certificateId: (await db.select().from(certificates).where(eq(certificates.userId, learner.userId)).all())[0]!.id, expectedVersion: 1, fullName: "John Smith" },
    }));
    const profile = await getMyProfile({ db, userId: learner.userId, now: T0 });
    expect(await errorOf(updateMyProfile({ db, userId: learner.userId, input: { expectedVersion: profile.version, certificateName: "Jhon Smith" }, now: T0 }))).toMatchObject({ code: "CERTIFICATE_NAME_LOCKED" });
    expect(await errorOf(updateMyProfile({ db, userId: learner.userId, input: { expectedVersion: profile.version, certificateName: "Someone Else" }, now: T0 }))).toMatchObject({ code: "CERTIFICATE_NAME_LOCKED" });
  });
}
