import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_KEY_CONFIG_ID } from "#server/auth/api-key-config";
import type { Auth } from "#server/auth/auth";
import { auditEvents } from "#server/db/schema/audit";
import { apikey, user } from "#server/db/schema/auth";
import { categories, courses, courseUpdates, lessons, questions, updateSections } from "#server/db/schema/courses";
import type { FetchLink } from "#server/features/courses";
import { discardCourseUpdate, publishCourseUpdate, startCourseUpdate } from "#server/features/courses/course-updates.service";
import { getCourseView, publishCourse } from "#server/features/courses/courses.service";
import { updateSection } from "#server/features/courses/sections.service";
import { SAMPLE_MANIFEST, sampleFiles, sampleZip } from "#server/features/courses/tests/course-files";
import { authorContext, PNG_BYTES } from "#server/features/courses/tests/fixtures";
import type { ApiResponse } from "#server/http/api-response";
import { API_KEY_INVALID_MESSAGE, handleCourseImport, handleCourseList, handleCourseReplace } from "#server/http/course-api";
import type { CourseApiOptions } from "#server/http/course-api";
import { createTestAuth } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { API_KEY_CALLS_PER_HOUR, COURSE_IMPORT_API_PATH, COURSE_LIST_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";

// The course API (M22, decision 0058; the list, JSON and the update id, decision 0073) as the route files run it: key from Authorization only, one 401 for every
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
  fetchLink?: FetchLink;
}

interface ApiOptionsOptions extends SendOptions {
  path: string;
}

function apiOptions(options: ApiOptionsOptions): CourseApiOptions {
  const { path, key, headers = {}, bytes = sampleZip(), query = "", fetchLink } = options;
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
    fetchLink,
  };
}

const sendImport = (options: SendOptions = {}) => handleCourseImport(apiOptions({
  path: COURSE_IMPORT_API_PATH,
  ...options,
}));
function sendReplace(options: SendOptions & { courseId: string; version: number | string; updateId?: string | null }) {
  const { courseId, version, updateId, ...rest } = options;
  return handleCourseReplace(apiOptions({
    path: COURSE_REPLACE_API_PATH,
    ...rest,
    query: `?courseId=${courseId}&expectedVersion=${version}${updateId ? `&updateId=${updateId}` : ""}`,
  }));
}
const sendList = (options: SendOptions = {}) => handleCourseList(apiOptions({ path: COURSE_LIST_API_PATH, ...options }));

interface ListBody {
  courses: { courseId: string; title: string; status: string; version: number; updateId: string | null; editedOnSite: boolean | null; archived: boolean; createdAt: string; editUrl: string }[];
  nextAfter: string | null;
}

async function listed(key: string) {
  const response = await sendList({ key });
  expect(response.status).toBe(200);
  return response.body as ListBody;
}

/** The author's own context, for what they do on the site between two calls. */
const onSite = () => ({ ...authorContext(db), actorId: authorId, now: Date.now() });

/** The sample course without an exam, so it can be published for real once its category exists. */
const PUBLISHABLE = { ...SAMPLE_MANIFEST, sections: SAMPLE_MANIFEST.sections.map(({ title, lessons: rows }) => ({ title, lessons: rows })) };

/** A course imported by the key and published by its author. */
async function publishedCourse(key: string) {
  await db.insert(categories).values({ id: crypto.randomUUID(), slug: "databases", name: "Databases", createdAt: START, updatedAt: START });
  const { courseId, version } = bodyOf(await sendImport({ key, bytes: sampleZip(PUBLISHABLE) })) as unknown as { courseId: string; version: number };
  await publishCourse({ ...onSite(), input: { id: courseId, expectedVersion: version } });
  return { courseId, importedVersion: version };
}

const files = sampleFiles();
const SAMPLE_JSON = {
  course: SAMPLE_MANIFEST,
  lessons: Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith("lessons/"))),
  images: { "images/cover.png": "https://pics.example/cover.png", "images/table.png": "https://pics.example/table.png" },
};

function asJson(json: unknown = SAMPLE_JSON) {
  return { bytes: new TextEncoder().encode(JSON.stringify(json)), headers: { "content-type": "application/json" } };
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
      updateId: null,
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

  it("takes only JSON or a zip, up to 10 MB, checked before and while reading; the 415 names both", async () => {
    const { key } = await makeKey();
    const refused = await sendImport({ key, headers: { "content-type": "text/plain" } });
    expect([refused.status, bodyOf(refused).code]).toEqual([415, "UNSUPPORTED_MEDIA_TYPE"]);
    expect(bodyOf(refused).message).toMatch(/application\/json.*application\/zip/);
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

describe("a course as JSON", () => {
  const fetchLink: FetchLink = async () => new Response(new Uint8Array(PNG_BYTES));

  /** What was saved, without the ids and image names each import makes new. */
  async function savedShape(courseId: string) {
    const view = await getCourseView({ db, actorId: authorId, id: courseId });
    const lessonRows = await db.select().from(lessons).where(eq(lessons.courseId, courseId)).all();
    const questionRows = await db.select().from(questions).where(eq(questions.courseId, courseId)).all();
    return {
      details: [view.title, view.summary, view.description, view.categoryId, view.coverUrl !== null, view.examEnabled, view.examQuestionsPerTry],
      sections: view.sections.map((section) => [section.title, section.lessons.map((lesson) => [lesson.title, lesson.type, lesson.durationSeconds, lesson.questionCount])]),
      bodies: lessonRows.map((row) => [row.title, row.description, row.videoRef, row.documentBody?.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID") ?? null]),
      questions: questionRows.map((row) => [row.pool, row.type, row.prompt, row.explanation]),
    };
  }

  it("saves the same as the .zip of the same course, on import and on replace", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const fromZip = await sendImport({ key });
    const fromJson = await sendImport({ key, ...asJson(), fetchLink });
    expect([fromZip.status, fromJson.status]).toEqual([201, 201]);
    const [zipCourse, jsonCourse] = [fromZip, fromJson].map((response) => bodyOf(response) as unknown as { courseId: string; version: number; notes: unknown });
    expect(await savedShape(jsonCourse!.courseId)).toEqual(await savedShape(zipCourse!.courseId));
    expect(jsonCourse!.notes).toEqual(zipCourse!.notes);

    const again = await sendReplace({ key, courseId: jsonCourse!.courseId, version: jsonCourse!.version, ...asJson(), fetchLink });
    expect(again.status).toBe(200);
    expect(await savedShape(jsonCourse!.courseId)).toEqual(await savedShape(zipCourse!.courseId));
  });

  it("a stale replace opens no picture link: another version, another update, or somebody else's course", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const { courseId, version } = bodyOf(await sendImport({ key })) as unknown as { courseId: string; version: number };
    const opened = vi.fn(fetchLink);
    const send = (target: { courseId: string; version: number; updateId?: string }) => sendReplace({ key, ...target, ...asJson(), fetchLink: opened });
    expect(bodyOf(await send({ courseId, version: version + 1 })).code).toBe("VERSION_CONFLICT");
    expect(bodyOf(await send({ courseId, version, updateId: crypto.randomUUID() })).code).toBe("VERSION_CONFLICT");
    expect(bodyOf(await send({ courseId: crypto.randomUUID(), version })).code).toBe("COURSE_NOT_FOUND");
    expect(opened).not.toHaveBeenCalled();
    expect((await send({ courseId, version })).status).toBe(200);
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it("a picture link that isn't public https is refused as in the Allow upload, and nothing is saved", async () => {
    const { key } = await makeKey();
    const response = await sendImport({ key, ...asJson({ ...SAMPLE_JSON, images: { ...SAMPLE_JSON.images, "images/table.png": "http://127.0.0.1/a.png" } }), fetchLink });
    expect([response.status, bodyOf(response).code]).toEqual([400, "COURSE_FILE_INVALID"]);
    expect(await db.select().from(courses).all()).toEqual([]);
  });
});

describe("GET /api/v1/courses", () => {
  it("answers exactly these fields for the key owner's courses, newest first; nothing cached, no CORS", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const first = bodyOf(await sendImport({ key }));
    vi.setSystemTime(START + 1000);
    const second = bodyOf(await sendImport({ key, bytes: sampleZip({ ...SAMPLE_MANIFEST, title: "Second" }) }));
    const response = await sendList({ key });
    expect(response.status).toBe(200);
    expect(response.headers).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
    const item = { status: "draft", updateId: null, editedOnSite: false, archived: false };
    // toStrictEqual: a new field here must be a decision, not an accident.
    expect(response.body).toStrictEqual({
      courses: [
        { ...item, courseId: second.courseId, title: "Second", version: second.version, createdAt: "2026-12-19T00:00:01.000Z", editUrl: second.editUrl },
        { ...item, courseId: first.courseId, title: SAMPLE_MANIFEST.title, version: first.version, createdAt: "2026-12-19T00:00:00.000Z", editUrl: first.editUrl },
      ],
      nextAfter: null,
    });
  });

  it("never shows another author's courses, also with their course id in after", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const mine = bodyOf(await sendImport({ key })).courseId as string;
    await insertTestAuthor({ db, id: "author-2" });
    vi.setSystemTime(START + 1000);
    const theirs = [];
    for (const title of ["Theirs, older", "Theirs, newer"]) {
      const { courseId } = bodyOf(await sendImport({ key, bytes: sampleZip({ ...SAMPLE_MANIFEST, title }) })) as { courseId: string };
      await db.update(courses).set({ ownerId: "author-2" }).where(eq(courses.id, courseId));
      theirs.push(courseId);
    }
    expect((await listed(key)).courses.map((course) => course.courseId)).toEqual([mine]);
    for (const after of theirs) {
      const page = (await sendList({ key, query: `?after=${after.toUpperCase()}` })).body as ListBody;
      expect(page.courses.map((course) => course.courseId), after).toEqual([mine]);
    }
    expect((await sendList({ key, query: `?after=${mine}` })).body).toEqual({ courses: [], nextAfter: null });
  });

  it("needs the replace scope, an active author and a key: 403, 403 and 401", async () => {
    const importOnly = await makeKey();
    const both = await makeKey({ actions: ["import", "replace"] });
    const refusal = async (options: SendOptions) => {
      const response = await sendList(options);
      return [response.status, bodyOf(response).code];
    };
    expect(await refusal({ key: importOnly.key })).toEqual([403, "FORBIDDEN"]);
    expect(await refusal({ headers: { cookie: authorCookie } })).toEqual([401, "API_KEY_INVALID"]);
    await db.update(user).set({ authorStatus: "revoked" }).where(eq(user.id, authorId));
    expect(await refusal({ key: both.key })).toEqual([403, "FORBIDDEN"]);
  });

  it(`counts against the key's ${API_KEY_CALLS_PER_HOUR} calls: the next one is 429 with retry-after`, async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    for (let call = 0; call < API_KEY_CALLS_PER_HOUR; call += 1) expect((await sendList({ key })).status).toBe(200);
    const response = await sendList({ key });
    expect([response.status, bodyOf(response).code, response.headers["retry-after"]]).toEqual([429, "RATE_LIMITED", "3600"]);
  });

  it("a bad after is 400 VALIDATION_FAILED", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    for (const after of ["", "2", "not-an-id"]) {
      const response = await sendList({ key, query: `?after=${after}` });
      expect([response.status, bodyOf(response).code], after).toEqual([400, "VALIDATION_FAILED"]);
    }
  });
});

describe("a script that keeps a course up to date", () => {
  it("import, publish, 409, list, replace, list, an edit by the author, list", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const { courseId, importedVersion } = await publishedCourse(key);
    expect((await sendReplace({ key, courseId, version: importedVersion })).status).toBe(409);

    const [live] = (await listed(key)).courses;
    expect(live).toMatchObject({ courseId, status: "published", updateId: null, editedOnSite: null });
    const bytes = sampleZip({ ...PUBLISHABLE, title: "Next edition" });
    const replaced = await sendReplace({ key, courseId, version: live!.version, bytes });
    expect(replaced.status).toBe(200);
    const { version, updateId } = bodyOf(replaced) as unknown as { version: number; updateId: string };
    const update = await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, courseId)).get();
    expect([updateId, version]).toEqual([update!.id, update!.version]);
    // The update's title and numbers, while learners still see the first edition.
    expect((await listed(key)).courses).toMatchObject([{ courseId, title: "Next edition", status: "published", version, updateId, editedOnSite: false }]);

    const [section] = await db.select().from(updateSections).where(eq(updateSections.courseId, courseId)).all();
    await updateSection({ ...onSite(), input: { id: section!.id, expectedVersion: section!.version, title: "By hand" } });
    const [edited] = (await listed(key)).courses;
    expect(edited).toMatchObject({ updateId, editedOnSite: true });
    expect(edited!.version).toBeGreaterThan(version);
    expect((await sendReplace({ key, courseId, version, updateId })).status).toBe(409);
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
    expect(replaced).toEqual({ courseId, version: expect.any(Number), updateId: null, notes: expect.any(Object) });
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
      const { version, updateId } = bodyOf(started) as unknown as { version: number; updateId: string };
      const update = await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, courseId)).get();
      expect([update?.version, update?.baseVersion], status).toEqual([version, liveVersion]);
      // The next replace names the update; the live course's version is stale now, and a missing id means the course itself.
      expect((await sendReplace({ key, courseId, version: liveVersion })).status, status).toBe(409);
      expect((await sendReplace({ key, courseId, version })).status, status).toBe(409);
      const second = await sendReplace({ key, courseId, version, updateId });
      expect([second.status, bodyOf(second).updateId], status).toEqual([200, updateId]);
      expect((await db.select().from(courses).where(eq(courses.id, courseId)).get())?.version, status).toBe(liveVersion);
    }
  });

  it("a number from one update never writes into a later one that reached it: 409 with the old id and with none", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const { courseId } = await publishedCourse(key);
    const [live] = (await listed(key)).courses;
    const old = bodyOf(await sendReplace({ key, courseId, version: live!.version, bytes: sampleZip(PUBLISHABLE) })) as unknown as { version: number; updateId: string };
    await publishCourseUpdate({ ...onSite(), input: { courseId, expectedVersion: old.version } });

    // The author opens the next update and edits it, and its number becomes the old one's.
    const [published] = (await listed(key)).courses;
    await startCourseUpdate({ ...onSite(), input: { courseId, expectedVersion: published!.version } });
    const [section] = await db.select().from(updateSections).where(eq(updateSections.courseId, courseId)).all();
    await updateSection({ ...onSite(), input: { id: section!.id, expectedVersion: section!.version, title: "By hand" } });
    await db.update(courseUpdates).set({ version: old.version }).where(eq(courseUpdates.courseId, courseId));
    const later = async () => [await db.select().from(courseUpdates).all(), await db.select().from(updateSections).all()];
    const before = await later();

    for (const updateId of [old.updateId, undefined]) {
      const response = await sendReplace({ key, courseId, version: old.version, updateId, bytes: sampleZip(PUBLISHABLE) });
      expect(response.status, String(updateId)).toBe(409);
      expect(bodyOf(response)).toEqual({ code: "VERSION_CONFLICT", status: 409, message: expect.any(String), data: { requestId: "request-1" } });
      expect(await later()).toEqual(before);
    }
  });

  it("an update id sent for a draft, or for a course whose update is gone, is 409", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    const draft = await importedDraft(key);
    expect(bodyOf(await sendReplace({ key, ...draft, updateId: crypto.randomUUID() })).code).toBe("VERSION_CONFLICT");
    const { courseId } = await publishedCourse(key);
    const live = (await listed(key)).courses.find((course) => course.courseId === courseId)!;
    const { version, updateId } = bodyOf(await sendReplace({ key, courseId, version: live.version, bytes: sampleZip(PUBLISHABLE) })) as unknown as { version: number; updateId: string };
    await discardCourseUpdate({ ...onSite(), input: { courseId, expectedVersion: version } });
    expect(bodyOf(await sendReplace({ key, courseId, version: live.version, updateId })).code).toBe("VERSION_CONFLICT");
  });

  it("needs courseId and expectedVersion in the query, and a real updateId when there is one", async () => {
    const { key } = await makeKey({ actions: ["import", "replace"] });
    for (const [courseId, version] of [["not-an-id", 1], [crypto.randomUUID(), 0], [crypto.randomUUID(), "1.5"], [crypto.randomUUID(), ""]] as const) {
      expect(bodyOf(await sendReplace({ key, courseId, version })).code, `${courseId} ${version}`).toBe("VALIDATION_FAILED");
    }
    for (const updateId of ["null", "7"]) {
      expect(bodyOf(await sendReplace({ key, courseId: crypto.randomUUID(), version: 1, updateId })).code, updateId).toBe("VALIDATION_FAILED");
    }
    expect(bodyOf(await sendReplace({ key, courseId: crypto.randomUUID(), version: 1 })).code).toBe("COURSE_NOT_FOUND");
  });
});
