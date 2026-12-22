import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Auth } from "#server/auth/auth";
import { apikey, user } from "#server/db/schema/auth";
import { outboxMessages } from "#server/db/schema/outbox";
import { sendApiKeyEndEmails } from "#server/features/api-keys";
import type { EmailPayload } from "#server/features/outbox";
import { createTestAuth } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";

// The api-keys:end-emails job (decision 0075) on SQLite from the real migrations, with keys made by the real plugin.

const START = Date.parse("2026-12-06T03:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const SITE = "https://learn.example";
/** When a 30-day key made at START ends, and the first moment its email is due. */
const END = START + 30 * DAY;
const DUE = END - 7 * DAY;

let db: Db;
let client: Awaited<ReturnType<typeof createTestDb>>["client"];
let auth: Auth;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  ({ db, client } = await createTestDb());
  auth = createTestAuth({ db });
  await insertTestAuthor({ db, id: "author-1" });
  await insertTestAuthor({ db, id: "author-2" });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface MakeKeyOptions {
  userId?: string;
  name?: string;
  days?: number;
}

function makeKey(options: MakeKeyOptions = {}) {
  const { userId = "author-1", name = "agent", days = 30 } = options;
  return auth.api.createApiKey({
    body: { configId: "course-import", userId, name, expiresIn: days * 86400, permissions: { course: ["import"] } },
  });
}

function runAt(now: number) {
  return sendApiKeyEndEmails({ db, siteOrigin: SITE, now });
}

async function emails() {
  const rows = await db.select().from(outboxMessages).all();
  return rows.map((row) => JSON.parse(row.payloadJson) as EmailPayload);
}

async function markedKeys() {
  const rows = await db.select({ id: apikey.id, at: apikey.endEmailAt }).from(apikey).all();
  return rows.filter((row) => row.at !== null).map((row) => row.id);
}

/** Runs `action` after the job read its due keys and before its first batch commits. */
function beforeFirstBatch(action: () => Promise<unknown>) {
  const batch = db.batch.bind(db);
  vi.spyOn(db, "batch").mockImplementationOnce((async (statements: Parameters<Db["batch"]>[0]) => {
    await action();
    return batch(statements);
  }) as Db["batch"]);
}

describe("which keys are due", () => {
  it.each([30, 90])("a %i-day key, from 7 days before its end until it ends", async (days) => {
    const { id } = await makeKey({ days });
    const end = START + days * DAY;
    expect(await runAt(end - 8 * DAY)).toEqual({ made: 0, skipped: 0 });
    expect(await runAt(end - 7 * DAY - 1)).toEqual({ made: 0, skipped: 0 });
    expect(await runAt(end - 7 * DAY)).toEqual({ made: 1, skipped: 0 });
    expect(await markedKeys()).toEqual([id]);
  });

  it("a key that ends in an hour, when the job was down until now", async () => {
    await makeKey();
    expect(await runAt(END - 60 * 60 * 1000)).toEqual({ made: 1, skipped: 0 });
  });

  it("not a 7-day key, at any time", async () => {
    await makeKey({ days: 7 });
    for (const now of [START, START + 1, START + 3 * DAY, START + 7 * DAY - 1]) expect((await runAt(now)).made).toBe(0);
  });

  it("not a key that has ended, a disabled one or one of another kind", async () => {
    const { id } = await makeKey();
    expect((await runAt(END)).made).toBe(0);
    await db.update(apikey).set({ enabled: false }).where(eq(apikey.id, id));
    expect((await runAt(DUE)).made).toBe(0);
    await db.update(apikey).set({ enabled: true, configId: "default" }).where(eq(apikey.id, id));
    expect((await runAt(DUE)).made).toBe(0);
  });

  it.each([
    ["is suspended", { suspendedAt: new Date(START), suspendedBy: "admin" }, { suspendedAt: null, suspendedBy: null }],
    ["is no longer an author", { authorStatus: "revoked" }, { authorStatus: "active" }],
    ["has an unverified email", { emailVerified: false }, { emailVerified: true }],
  ] as const)("not while its owner %s, and the key stays unmarked for later", async (_name, change, back) => {
    await makeKey();
    await db.update(user).set(change).where(eq(user.id, "author-1"));
    expect(await runAt(DUE)).toEqual({ made: 0, skipped: 0 });
    expect(await markedKeys()).toEqual([]);
    await db.update(user).set(back).where(eq(user.id, "author-1"));
    expect((await runAt(DUE)).made).toBe(1);
  });

  it("at most 50 a run, soonest end first, and the next run takes the rest", async () => {
    const key = { configId: "course-import", referenceId: "author-1", createdAt: new Date(START), updatedAt: new Date(START) };
    // Inserted latest end first, so insertion order can't pass for the right one.
    for (let index = 51; index > 0; index -= 1) {
      await db.insert(apikey).values({ ...key, id: `k${index}`, name: `k${index}`, key: `hash-${index}`, expiresAt: new Date(DUE + index * 60_000) });
    }
    expect((await runAt(DUE)).made).toBe(50);
    expect(await markedKeys()).not.toContain("k51");
    expect((await runAt(DUE)).made).toBe(1);
  });
});

describe("one email or none", () => {
  it("running the job again makes no second email", async () => {
    await makeKey();
    await runAt(DUE);
    expect(await runAt(DUE + DAY)).toEqual({ made: 0, skipped: 0 });
    expect(await emails()).toHaveLength(1);
  });

  it("two runs that both read the key make one email", async () => {
    await makeKey();
    beforeFirstBatch(async () => expect(await runAt(DUE)).toEqual({ made: 1, skipped: 0 }));
    expect(await runAt(DUE)).toEqual({ made: 0, skipped: 1 });
    expect(await emails()).toHaveLength(1);
  });

  it("a key revoked between the read and the batch makes none, and the next key still gets its own", async () => {
    const first = await makeKey({ name: "first" });
    vi.setSystemTime(START + 1000);
    await makeKey({ name: "second" });
    beforeFirstBatch(() => db.delete(apikey).where(eq(apikey.id, first.id)));
    expect(await runAt(DUE + 1000)).toEqual({ made: 1, skipped: 1 });
    expect((await emails()).map((email) => email.text)).toEqual([expect.stringContaining("“second”")]);
  });

  it("a failing key doesn't stop the others, stays due, and is logged by its id only", async () => {
    const bad = await makeKey({ name: "bad-name" });
    vi.setSystemTime(START + 1000);
    const good = await makeKey({ userId: "author-2" });
    await client.execute(`CREATE TRIGGER refuse BEFORE INSERT ON outbox_messages
      WHEN json_extract(new.payload_json, '$.to') = 'author-1@example.com' BEGIN SELECT RAISE(ABORT, 'refused'); END`);
    await expect(runAt(DUE + 1000)).rejects.toThrow("API key end emails failed: 1");
    expect(await markedKeys()).toEqual([good.id]);
    const logged = JSON.stringify([vi.mocked(console.error).mock.calls, vi.mocked(console.log).mock.calls]);
    expect(logged).toContain(bad.id);
    for (const secret of ["bad-name", "author-1@example.com", bad.key.slice(0, 8)]) expect(logged).not.toContain(secret);

    await client.execute("DROP TRIGGER refuse");
    expect((await runAt(DUE + 1000)).made).toBe(1);
  });
});

describe("the email", () => {
  it("goes to the key's own owner: two authors each get only their own", async () => {
    await makeKey({ userId: "author-1", name: "one" });
    await makeKey({ userId: "author-2", name: "two" });
    await runAt(DUE);
    const sent = (await emails()).map((email) => [email.to, /“(.*?)”/.exec(email.text)![1]]).sort();
    expect(sent).toEqual([["author-1@example.com", "one"], ["author-2@example.com", "two"]]);
  });

  it("says the Cambodia date, the escaped name and both pages, and never the key, its start or its hash", async () => {
    // 17:30 UTC on January 4 is already January 5 in Cambodia.
    vi.setSystemTime(Date.parse("2026-12-05T17:30:00Z"));
    const created = await makeKey({ name: "<b>CI</b> & \"me\"" });
    await runAt(DUE);
    const [email] = await emails();
    expect(email!.subject).toBe("Your API key ends on January 5, 2027");
    expect(email!.text).toContain("Your API key “<b>CI</b> & \"me\"” ends on January 5, 2027, Cambodia time.");
    expect(email!.text).toContain(`${SITE}/author/api-keys\n`);
    expect(email!.text).toContain(`${SITE}/docs/automation has the steps, under “Change the key in time”.`);
    expect(email!.html).toContain("“&#60;b&#62;CI&#60;/b&#62; &#38; &#34;me&#34;”");
    expect(email!.html).not.toContain("<b>");
    expect(email!.html).toContain(`href="${SITE}/author/api-keys"`);
    const hash = createHash("sha256").update(created.key).digest("base64url");
    for (const secret of [created.key, created.key.slice(0, 8), hash]) expect(JSON.stringify(email)).not.toContain(secret);
  });
});
