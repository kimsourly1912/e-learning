import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_KEY_CONFIG_ID } from "#server/auth/api-key-config";
import type { Auth } from "#server/auth/auth";
import { auditEvents } from "#server/db/schema/audit";
import { apikey, user } from "#server/db/schema/auth";
import { categories, courses, courseUpdates } from "#server/db/schema/courses";
import { SAMPLE_MANIFEST, sampleZip } from "#server/features/courses/tests/course-files";
import type { ApiResponse } from "#server/http/api-response";
import { API_KEY_INVALID_MESSAGE, handleCourseImport, handleCourseReplace } from "#server/http/course-api";
import type { CourseApiOptions } from "#server/http/course-api";
import { createTestAuth } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { API_KEY_CALLS_PER_HOUR, COURSE_IMPORT_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";

// The course import API (M22, decision 0058) as the route files run it: key from Authorization only, one 401 for every
// bad key, 403 for a missing scope or an ex-author, the per-key limit, the body checks, and the service's answers in the
// app's error format (a 409 never carries the current version here).

const START = Date.parse("2026-12-19T00:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = "correct horse battery";

let db: Db;
let auth: Auth;
let memory: ReturnType<typeof createMemoryFileStore>;
let authorId: string;
let authorCookie: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  ({ db } = await createTestDb());
  auth = createTestAuth({ db });
  memory = createMemoryFileStore();
  const { headers, response } = await auth.api.signUpEmail({ body: { email: "author@example.com", password: PASSWORD, name: "Author" }, returnHeaders: true });
  authorId = response.user.id;
  authorCookie = headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  await db.update(user).set({ authorStatus: "active" }).where(eq(user.id, authorId));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function makeKey(options: { actions?: string[]; days?: number } = {}) {
  const { actions = ["import"], days = 30 } = options;
  const created = await auth.api.createApiKey({
    body: { configId: API_KEY_CONFIG_ID, userId: authorId, name: "agent", expiresIn: days * 86400, permissions: { course: actions } },
  });
  return created;
}

interface SendOptions {
  key?: string;
  headers?: Record<string, string>;
  bytes?: Uint8Array;
  query?: string;
}

interface ApiOptionsOptions extends SendOptions {
  path: string;
}

function apiOptions(options: ApiOptionsOptions): CourseApiOptions {
  const { path, key, headers = {}, bytes = sampleZip(), query = "" } = options;
  const all = new Headers({ "content-type": "application/zip", "content-length": String(bytes.byteLength), ...headers });
  if (key !== undefined) all.set("authorization", `Bearer ${key}`);
  return {
    auth,
    db,
    files: memory.store,
    outboxSenders: { email: async () => {}, r2Delete: async () => {} },
    requestId: "request-1",
    now: Date.now(),
    waitUntil: () => {},
    url: new URL(`http://localhost${path}${query}`),
    headers: all,
    body: new Response(new Uint8Array(bytes)).body,
  };
}

const sendImport = (options: SendOptions = {}) => handleCourseImport(apiOptions({
  path: COURSE_IMPORT_API_PATH,
  ...options,
}));
function sendReplace(options: SendOptions & { courseId: string; version: number | string }) {
  const { courseId, version, ...rest } = options;
  return handleCourseReplace(apiOptions({
    path: COURSE_REPLACE_API_PATH,
    ...rest,
    query: `?courseId=${courseId}&expectedVersion=${version}`,
  }));
}

function bodyOf(response: ApiResponse) {
  return response.body as { code?: string; message?: string; data?: Record<string, unknown>; [key: string]: unknown };
}

describe("POST /api/v1/courses/import", () => {
  it("imports with a key: 201, the draft's id and version, where to edit it and the notes; nothing cached, no CORS", async () => {
    const { key } = await makeKey();
    const response = await sendImport({ key });
    expect(response.status).toBe(201);
    const body = bodyOf(response) as { courseId: string; version: number; editUrl: string; notes: unknown };
    expect(body).toEqual({
      courseId: expect.any(String),
      version: expect.any(Number),
      editUrl: `/author/courses/${body.courseId}`,
      notes: { unmatchedCategory: "databases", publishProblems: ["CATEGORY_MISSING", "EXAM_POOL_TOO_SMALL"], ignoredFiles: [] },
    });
    expect(response.headers).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
    expect(await db.select().from(courses).where(eq(courses.id, body.courseId)).get()).toMatchObject({ status: "draft", ownerId: authorId, version: body.version });
  });

  it("records the key in the audit row, by id only", async () => {
    const created = await makeKey();
    const body = bodyOf(await sendImport({ key: created.key })) as { courseId: string };
    const [row] = await db.select().from(auditEvents).where(eq(auditEvents.targetId, body.courseId)).all();
    expect(row).toMatchObject({ action: "course.import", actorId: authorId });
    expect(JSON.parse(row!.metadataJson)).toMatchObject({ via: "api_key", keyId: created.id });
    const [stored] = await db.select().from(apikey).all();
    const audit = JSON.stringify(await db.select().from(auditEvents).all());
    expect(audit).not.toContain(created.key);
    expect(audit).not.toContain(stored!.key);
  });

  it("missing, wrong, cut, expired and revoked keys get the same 401; nothing is read or saved", async () => {
    const expiring = await makeKey({ days: 7 });
    const revoked = await makeKey();
    await db.delete(apikey).where(eq(apikey.id, revoked.id));
    const cases: SendOptions[] = [
      {},
      { key: `el_${"Q".repeat(64)}` },
      { key: expiring.key.slice(0, 40) },
      { key: revoked.key },
      { headers: { authorization: expiring.key } },
      { headers: { "x-api-key": expiring.key } },
    ];
    for (const options of cases) {
      const response = await sendImport(options);
      expect([response.status, bodyOf(response).code, bodyOf(response).message], JSON.stringify(options)).toEqual([401, "API_KEY_INVALID", API_KEY_INVALID_MESSAGE]);
    }
    vi.setSystemTime(START + 7 * DAY + 1);
    expect(bodyOf(await sendImport({ key: expiring.key })).message).toBe(API_KEY_INVALID_MESSAGE);
    expect(await db.select().from(courses).all()).toEqual([]);
  });

  it("the author's session cookie without a key is 401: cookies are never read", async () => {
    const response = await sendImport({ headers: { cookie: authorCookie } });
    expect([response.status, bodyOf(response).code]).toEqual([401, "API_KEY_INVALID"]);
  });

  it("a key whose owner is no longer the author is 403", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    await db.update(user).set({ authorStatus: "revoked" }).where(eq(user.id, authorId));
    const response = await sendImport({ key });
    expect([response.status, bodyOf(response).code]).toEqual([403, "FORBIDDEN"]);
  });

  it(`the ${API_KEY_CALLS_PER_HOUR + 1}st call of a key is 429 with retry-after; a refused call reads no body`, async () => {
    const { key } = await makeKey();
    for (let call = 0; call < API_KEY_CALLS_PER_HOUR; call += 1) {
      expect((await sendImport({ key, headers: { "content-type": "text/plain" } })).status).toBe(415);
    }
    const response = await sendImport({ key });
    expect([response.status, bodyOf(response).code, response.headers["retry-after"]]).toEqual([429, "RATE_LIMITED", "3600"]);
    expect(await db.select().from(courses).all()).toEqual([]);
  });

  it("takes only a zip body up to 10 MB, checked before and while reading", async () => {
    const { key } = await makeKey();
    expect(bodyOf(await sendImport({ key, headers: { "content-type": "application/json" } })).code).toBe("UNSUPPORTED_MEDIA_TYPE");
    expect((await sendImport({ key, headers: { "content-length": String(10 * 1024 * 1024 + 1) } })).status).toBe(413);
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    const response = await sendImport({ key, bytes: big, headers: { "content-length": "100" } });
    expect([response.status, bodyOf(response).code]).toEqual([413, "PAYLOAD_TOO_LARGE"]);
  });

  it("a broken file is 400 COURSE_FILE_INVALID with its problems", async () => {
    const { key } = await makeKey();
    const response = await sendImport({ key, bytes: sampleZip({ ...SAMPLE_MANIFEST, title: "" }) });
    expect(response.status).toBe(400);
    expect(bodyOf(response)).toMatchObject({ code: "COURSE_FILE_INVALID", data: { requestId: "request-1", problems: [expect.objectContaining({ code: expect.any(String) })] } });
  });

  it("an unexpected failure is a plain 500 whose log names the key by id only", async () => {
    const created = await makeKey();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    memory.store.put = () => Promise.reject(new Error("R2 down"));
    const response = await sendImport({ key: created.key });
    expect(bodyOf(response)).toEqual({ code: "INTERNAL", status: 500, message: "Internal error", data: { requestId: "request-1" } });
    const lines = logged.mock.calls.map((args) => args.map(String).join(" ")).join("\n");
    expect(lines).toContain(created.id);
    expect(lines).not.toContain(created.key);
    expect(lines).not.toContain(created.key.slice(3, 20));
  });
});

describe("POST /api/v1/courses/replace", () => {
  async function importedDraft(key: string) {
    return bodyOf(await sendImport({ key })) as { courseId: string; version: number };
  }

  it("replaces a draft with a key allowed to: 200, same id, next version", async () => {
    const created = await makeKey({ actions: ["import", "replace"] });
    const { courseId, version } = await importedDraft(created.key);
    const response = await sendReplace({ key: created.key, courseId, version, bytes: sampleZip({ ...SAMPLE_MANIFEST, title: "Second take" }) });
    expect(response.status).toBe(200);
    const replaced = bodyOf(response) as { courseId: string; version: number; notes: unknown };
    expect(replaced).toEqual({ courseId, version: expect.any(Number), notes: expect.any(Object) });
    expect(replaced.version).toBeGreaterThan(version);
    expect(await db.select().from(courses).where(eq(courses.id, courseId)).get()).toMatchObject({ title: "Second take", version: replaced.version });
    const [row] = await db.select().from(auditEvents).where(eq(auditEvents.action, "course.replace")).all();
    expect(JSON.parse(row!.metadataJson)).toMatchObject({ via: "api_key", keyId: created.id });
  });

  it("an import-only key is 403 on replace, and the draft is unchanged", async () => {
    const { key } = await makeKey();
    const { courseId, version } = await importedDraft(key);
    const response = await sendReplace({ key, courseId, version });
    expect([response.status, bodyOf(response).code]).toEqual([403, "FORBIDDEN"]);
    expect(await db.select().from(courses).where(eq(courses.id, courseId)).get()).toMatchObject({ version });
  });

  it("a stale version is 409 VERSION_CONFLICT without the current version", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const { courseId, version } = await importedDraft(key);
    expect((await sendReplace({ key, courseId, version })).status).toBe(200);
    const response = await sendReplace({ key, courseId, version });
    expect(response.status).toBe(409);
    expect(bodyOf(response)).toEqual({ code: "VERSION_CONFLICT", status: 409, message: expect.any(String), data: { requestId: "request-1" } });
  });

  it("published and unpublished courses get the file in their update (M23): started once, then its version; live untouched", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const { courseId, version: liveVersion } = await importedDraft(key);
    const [category] = await db.insert(categories).values({ id: crypto.randomUUID(), slug: "db", name: "DB", createdAt: START, updatedAt: START }).returning();
    for (const status of ["published", "unpublished"] as const) {
      await db.delete(courseUpdates).where(eq(courseUpdates.courseId, courseId));
      await db.update(courses).set({ status, categoryId: category!.id, publishedAt: START }).where(eq(courses.id, courseId));
      const started = await sendReplace({ key, courseId, version: liveVersion });
      expect(started.status, status).toBe(200);
      const { version } = bodyOf(started) as unknown as { version: number };
      const update = await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, courseId)).get();
      expect([update?.version, update?.baseVersion], status).toEqual([version, liveVersion]);
      // The next replace sends the update's version; the live course's is stale now.
      expect((await sendReplace({ key, courseId, version: liveVersion })).status, status).toBe(409);
      expect((await sendReplace({ key, courseId, version })).status, status).toBe(200);
      expect((await db.select().from(courses).where(eq(courses.id, courseId)).get())?.version, status).toBe(liveVersion);
    }
  });

  it("needs courseId and expectedVersion in the query", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    for (const [courseId, version] of [["not-an-id", 1], [crypto.randomUUID(), 0], [crypto.randomUUID(), "1.5"], [crypto.randomUUID(), ""]] as const) {
      expect(bodyOf(await sendReplace({ key, courseId, version })).code, `${courseId} ${version}`).toBe("VALIDATION_FAILED");
    }
    expect(bodyOf(await sendReplace({ key, courseId: crypto.randomUUID(), version: 1 })).code).toBe("COURSE_NOT_FOUND");
  });
});
