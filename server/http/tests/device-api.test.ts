import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VISITOR } from "#server/auth/actor";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { auditEvents } from "#server/db/schema/audit";
import { user } from "#server/db/schema/auth";
import { courses, courseUpdates, lessons } from "#server/db/schema/courses";
import { deviceGrants } from "#server/db/schema/device-grants";
import { getCourseView, publishCourse, updateCourse } from "#server/features/courses/courses.service";
import { startCourseUpdate } from "#server/features/courses/course-updates.service";
import { SAMPLE_MANIFEST, sampleFiles, sampleZip } from "#server/features/courses/tests/course-files";
import { authorContext, buildPublishableCourse, PNG_BYTES } from "#server/features/courses/tests/fixtures";
import { handleCourseUpload, handleDeviceCode, handleDeviceToken } from "#server/http/device-api";
import type { ApiResponse } from "#server/http/api-response";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createTestAuth, TEST_AUTH_BASE_URL } from "#server/testing/auth";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { callRpc, testContext } from "#server/testing/rpc";
import { insertTestAuthor, TEST_AUTHOR_ID } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { DEVICE_CODE_SECONDS, UPLOAD_TOKEN_SECONDS } from "#shared/device-grants";

// Approve first, then upload (M26, decision 0066) as its routes run it: an AI's three calls through the HTTP handlers and
// the author's part through /rpc, on the real migrations.

const START = Date.parse("2026-12-22T00:00:00Z");
const SECOND = 1000;
const SITE = "https://learn.example";

const AUTHOR: Actor = { kind: "user", userId: TEST_AUTHOR_ID, emailVerified: true, isAdmin: false, isAuthor: true };
const OTHER_AUTHOR: Actor = { ...AUTHOR, userId: "author-2" };
const LEARNER: Actor = { ...AUTHOR, userId: "author-2", isAuthor: false };

let db: Db;
let memory: ReturnType<typeof createMemoryFileStore>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  ({ db } = await createAuthorTestDb());
  await insertTestAuthor({ db, id: "author-2" });
  memory = createMemoryFileStore();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const wait = (seconds: number) => vi.setSystemTime(Date.now() + seconds * SECOND);

interface ApiRequestOptions {
  path: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
}

function apiRequest(options: ApiRequestOptions) {
  const { path, headers = {}, body } = options;
  return {
    db,
    now: Date.now(),
    requestId: "request-1",
    url: new URL(`${SITE}${path}`),
    headers: new Headers(headers),
    body: body === undefined ? null : new Response(typeof body === "string" ? body : new Uint8Array(body)).body,
  };
}

function bodyOf(response: ApiResponse) {
  return response.body as { code?: string; error?: string; data?: Record<string, unknown>; [key: string]: unknown };
}

function askCode(ip = "203.0.113.5") {
  return handleDeviceCode({ ...apiRequest({ path: "/api/v1/device/code", headers: { "cf-connecting-ip": ip } }), secret: "test-secret", siteOrigin: SITE });
}

async function newCode(ip?: string) {
  const response = await askCode(ip);
  expect(response.status).toBe(200);
  return response.body as { deviceCode: string; userCode: string; verifyUrl: string; expiresIn: number; interval: number };
}

function poll(deviceCode: string) {
  return handleDeviceToken(apiRequest({ path: "/api/v1/device/token", body: JSON.stringify({ deviceCode }) }));
}

interface DecideOptions {
  call: "lookup" | "approve" | "deny";
  actor?: Actor;
  input: unknown;
}

function decide(options: DecideOptions) {
  const { call, actor = AUTHOR, input } = options;
  return callRpc({ handler: createRpcHandler({ router, policies: POLICIES }), context: testContext({ db, actor }), path: `deviceGrant/${call}`, input });
}

type Target = "new" | { courseId: string; expectedVersion: number };

/** A code, allowed and collected: the upload token. */
async function allowedToken(target: Target = "new") {
  const { deviceCode, userCode } = await newCode();
  expect(await decide({ call: "approve", input: { userCode, target } })).toMatchObject({ status: 200, body: { ok: true } });
  const response = await poll(deviceCode);
  expect(response.status).toBe(200);
  return (response.body as { uploadToken: string }).uploadToken;
}

const files = sampleFiles();
const SAMPLE_JSON = {
  course: SAMPLE_MANIFEST,
  lessons: Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith("lessons/"))),
  images: { "images/cover.png": "https://pics.example/cover.png", "images/table.png": "https://pics.example/table.png" },
};

interface UploadOptions {
  token?: string;
  /** Left out: the sample course as JSON. */
  body?: string | Uint8Array;
  type?: string;
  headers?: Record<string, string>;
  /** Runs while the pictures are read, between the token check and the save. */
  meanwhile?: () => Promise<unknown>;
}

function upload(options: UploadOptions) {
  const { token, body = JSON.stringify(SAMPLE_JSON), type = "application/json", headers = {}, meanwhile } = options;
  const all = { "content-type": type, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }), ...headers };
  return handleCourseUpload({
    ...apiRequest({ path: "/api/v1/courses/upload", headers: all, body }),
    files: memory.store,
    outboxSenders: { email: async () => {}, r2Delete: async () => {} },
    waitUntil: () => {},
    fetchLink: async () => {
      await meanwhile?.();
      return new Response(new Uint8Array(PNG_BYTES));
    },
  });
}

const allCourses = () => db.select().from(courses).all();
const grantRow = async () => (await db.select().from(deviceGrants).all())[0]!;

async function liveCourse() {
  const { courseId } = await buildPublishableCourse({ db });
  const { version } = await getCourseView({ db, actorId: TEST_AUTHOR_ID, id: courseId });
  await publishCourse({ ...authorContext(db), input: { id: courseId, expectedVersion: version } });
  return { courseId, ...(await versionOf(courseId)) };
}

async function versionOf(courseId: string) {
  const { version } = await getCourseView({ db, actorId: TEST_AUTHOR_ID, id: courseId });
  return { version };
}

describe("the whole flow", () => {
  it("code, Allow, token, JSON upload: a draft owned by the approver, one audit row, nothing secret stored", async () => {
    const response = await askCode();
    expect(response.headers).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
    const code = response.body as Awaited<ReturnType<typeof newCode>>;
    expect(code).toEqual({
      deviceCode: expect.stringMatching(/^[\w-]{43}$/),
      userCode: expect.stringMatching(/^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/),
      verifyUrl: `${SITE}/approve?code=${code.userCode}`,
      expiresIn: 600,
      interval: 5,
    });
    expect(await poll(code.deviceCode)).toMatchObject({ status: 400, body: { error: "authorization_pending" } });

    // The author sees the code only; typing it in small letters without the dash works.
    const lookup = await decide({ call: "lookup", input: { userCode: code.userCode.toLowerCase().replace("-", " ") } });
    expect(lookup).toEqual({ status: 200, body: { userCode: code.userCode, createdAt: START, expiresAt: START + DEVICE_CODE_SECONDS * SECOND } });
    expect((await decide({ call: "approve", input: { userCode: code.userCode, target: "new" } })).status).toBe(200);

    wait(5);
    const token = await poll(code.deviceCode);
    expect(token).toEqual({
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
      body: { uploadToken: expect.stringMatching(/^elu_[\w-]{43}$/), expiresIn: 900 },
    });
    const { uploadToken } = token.body as { uploadToken: string };

    const saved = await upload({ token: uploadToken });
    const { courseId, version } = saved.body as { courseId: string; version: number };
    expect(saved).toEqual({
      status: 201,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
      body: {
        courseId,
        version: expect.any(Number),
        editUrl: `/author/courses/${courseId}`,
        notes: { unmatchedCategory: "databases", publishProblems: ["CATEGORY_MISSING", "EXAM_POOL_TOO_SMALL"], ignoredFiles: [] },
      },
    });
    expect(await allCourses()).toMatchObject([{ id: courseId, status: "draft", ownerId: TEST_AUTHOR_ID, publishedAt: null, version }]);

    const grant = await grantRow();
    expect(grant).toMatchObject({ status: "used", approvedBy: TEST_AUTHOR_ID });
    const [audit] = await db.select().from(auditEvents).where(eq(auditEvents.action, "course.import")).all();
    expect(audit).toMatchObject({ actorId: TEST_AUTHOR_ID, targetId: courseId });
    expect(JSON.parse(audit!.metadataJson)).toMatchObject({ via: "device", grantId: grant.id });
    const stored = JSON.stringify([grant, await db.select().from(auditEvents).all()]);
    for (const secret of [code.deviceCode, uploadToken, "203.0.113.5"]) expect(stored).not.toContain(secret);
  });

  it("a zip saves the same course as the JSON, and no answer carries an answer key", async () => {
    const fromJson = await upload({ token: await allowedToken() });
    const fromZip = await upload({ token: await allowedToken(), body: sampleZip(), type: "application/zip" });
    expect([fromJson.status, fromZip.status]).toEqual([201, 201]);
    const shape = async (response: ApiResponse) => {
      const view = await getCourseView({ db, actorId: TEST_AUTHOR_ID, id: String(bodyOf(response).courseId) });
      const rows = await db.select({ title: lessons.title, type: lessons.type, body: lessons.documentBody }).from(lessons).where(eq(lessons.courseId, view.id)).all();
      // Every id in the lesson bodies is made new for each import.
      const bodies = rows.map((row) => ({ ...row, body: row.body?.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID") ?? null }));
      return { title: view.title, sections: view.sections.map((section) => [section.title, section.lessons.map((lesson) => lesson.title)]), bodies };
    };
    expect(await shape(fromZip)).toEqual(await shape(fromJson));
    expect(bodyOf(fromZip).notes).toEqual(bodyOf(fromJson).notes);
    expect(JSON.stringify([fromJson.body, fromZip.body])).not.toMatch(/correct|acceptedAnswers|explanation/i);
  });
});

describe("before Allow", () => {
  it("nothing is accepted: no token exists, and neither code works as one", async () => {
    const { deviceCode, userCode } = await newCode();
    for (const token of [undefined, deviceCode, userCode, `elu_${deviceCode}`, `elu_${"A".repeat(43)}`]) {
      const response = await upload({ token });
      expect([response.status, bodyOf(response).code], token).toEqual([401, "UPLOAD_TOKEN_INVALID"]);
    }
    expect(await allCourses()).toEqual([]);
    expect(await grantRow()).toMatchObject({ status: "pending", uploadTokenHash: null });
  });

  it("a denied code answers access_denied and can't be allowed any more", async () => {
    const { deviceCode, userCode } = await newCode();
    expect((await decide({ call: "deny", input: { userCode } })).status).toBe(200);
    expect(bodyOf(await poll(deviceCode)).error).toBe("access_denied");
    for (const call of ["lookup", "approve", "deny"] as const) {
      const input = call === "approve" ? { userCode, target: "new" } : { userCode };
      expect(await decide({ call, input })).toMatchObject({ status: 404, body: { code: "DEVICE_CODE_NOT_FOUND" } });
    }
  });

  it("a code expires after 10 minutes, waiting or allowed", async () => {
    const waiting = await newCode();
    const allowed = await newCode();
    await decide({ call: "approve", input: { userCode: allowed.userCode, target: "new" } });
    wait(DEVICE_CODE_SECONDS);
    expect(await decide({ call: "lookup", input: { userCode: waiting.userCode } })).toMatchObject({ status: 404, body: { code: "DEVICE_CODE_NOT_FOUND" } });
    expect((await decide({ call: "approve", input: { userCode: waiting.userCode, target: "new" } })).status).toBe(404);
    expect((await decide({ call: "deny", input: { userCode: waiting.userCode } })).status).toBe(404);
    expect(bodyOf(await poll(waiting.deviceCode)).error).toBe("expired_token");
    expect(bodyOf(await poll(allowed.deviceCode)).error).toBe("expired_token");
  });

  it("polls under 5 seconds apart get slow_down, and an unread or unknown code its own error", async () => {
    const { deviceCode } = await newCode();
    const errors = [];
    for (const seconds of [0, 4, 1, 4]) {
      wait(seconds);
      errors.push(bodyOf(await poll(deviceCode)).error);
    }
    expect(errors).toEqual(["authorization_pending", "slow_down", "authorization_pending", "slow_down"]);
    expect(bodyOf(await poll("unknown")).error).toBe("expired_token");
    for (const body of ["", "{", "[]", "{\"deviceCode\":1}", JSON.stringify({ deviceCode: "x".repeat(5000) })]) {
      expect(await handleDeviceToken(apiRequest({ path: "/api/v1/device/token", body }))).toMatchObject({ status: 400, body: { error: "invalid_request" } });
    }
  });

  it("one IP has at most 3 codes waiting; a decided or expired one makes room", async () => {
    const [first] = [await newCode(), await newCode()];
    wait(60);
    await newCode();
    const refused = await askCode();
    expect(refused).toMatchObject({ status: 429, body: { code: "TOO_MANY_OPEN_CODES" } });
    expect(refused.headers["retry-after"]).toBe("540");
    expect((await db.select().from(deviceGrants).all()).length).toBe(3);
    await newCode("198.51.100.7");

    await decide({ call: "deny", input: { userCode: first!.userCode } });
    await newCode();
    expect((await askCode()).status).toBe(429);
    wait(540);
    await newCode();
  });
});

it("the cap counts an IPv6 network as one client: a 4th code from another address of the same /64 is refused", async () => {
  for (const ip of ["2001:db8:1:2::1", "2001:db8:1:2::2", "2001:0db8:0001:0002:aaaa:0:0:1"]) await newCode(ip);
  expect(await askCode("2001:db8:1:2:ffff::9")).toMatchObject({ status: 429, body: { code: "TOO_MANY_OPEN_CODES" } });
  await newCode("2001:db8:1:3::1");
});

describe("who may allow", () => {
  it("only an active author: a visitor gets 401 and a learner 403, on all three calls", async () => {
    const { userCode } = await newCode();
    for (const call of ["lookup", "approve", "deny"] as const) {
      const input = call === "approve" ? { userCode, target: "new" } : { userCode };
      expect([call, (await decide({ call, actor: VISITOR, input })).status]).toEqual([call, 401]);
      expect([call, (await decide({ call, actor: LEARNER, input })).status]).toEqual([call, 403]);
    }
    expect((await grantRow()).status).toBe("pending");
  });

  it("only into their own course: another author's is 404, like one that doesn't exist", async () => {
    const { courseId } = await buildPublishableCourse({ db });
    const { version } = await versionOf(courseId);
    const { userCode } = await newCode();
    const others = await decide({ call: "approve", actor: OTHER_AUTHOR, input: { userCode, target: { courseId, expectedVersion: version } } });
    const missing = await decide({ call: "approve", actor: OTHER_AUTHOR, input: { userCode, target: { courseId: crypto.randomUUID(), expectedVersion: version } } });
    expect(others).toMatchObject({ status: 404, body: { code: "COURSE_NOT_FOUND" } });
    expect(others).toEqual(missing);
    expect(await grantRow()).toMatchObject({ status: "pending", approvedBy: null, targetCourseId: null });
  });

  it("only at the version they saw: 409 with the current one", async () => {
    const { courseId } = await buildPublishableCourse({ db });
    const { version } = await versionOf(courseId);
    const { userCode } = await newCode();
    const stale = await decide({ call: "approve", input: { userCode, target: { courseId, expectedVersion: version - 1 } } });
    expect(stale).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT" } });
    expect((await grantRow()).status).toBe("pending");
  });
});

describe("the upload token", () => {
  it("is given once: later polls get expired_token", async () => {
    const { deviceCode, userCode } = await newCode();
    await decide({ call: "approve", input: { userCode, target: "new" } });
    expect((await poll(deviceCode)).status).toBe(200);
    // At once too: not slow_down, which would keep the AI asking.
    expect(bodyOf(await poll(deviceCode)).error).toBe("expired_token");
    wait(5);
    expect(bodyOf(await poll(deviceCode)).error).toBe("expired_token");
  });

  it("saves once", async () => {
    const token = await allowedToken();
    expect((await upload({ token })).status).toBe(201);
    expect(await upload({ token })).toMatchObject({ status: 401, body: { code: "UPLOAD_TOKEN_INVALID" } });
    expect((await allCourses()).length).toBe(1);
  });

  it("saves once when it is used while another upload is still reading its pictures; that one keeps no files", async () => {
    const token = await allowedToken();
    let first: Promise<ApiResponse> | undefined;
    const second = await upload({ token, meanwhile: () => (first ??= upload({ token, body: sampleZip(), type: "application/zip" })) });
    expect((await first)?.status).toBe(201);
    expect(second).toMatchObject({ status: 401, body: { code: "UPLOAD_TOKEN_INVALID" } });
    const [course, ...rest] = await allCourses();
    expect(rest).toEqual([]);
    expect([...memory.files.keys()].filter((key) => key.startsWith("covers/"))).toEqual([course!.coverKey]);
  });

  it("ends after 15 minutes", async () => {
    const token = await allowedToken();
    wait(UPLOAD_TOKEN_SECONDS - 1);
    expect((await upload({ token, body: "{}" })).status).toBe(400);
    wait(1);
    expect(await upload({ token })).toMatchObject({ status: 401, body: { code: "UPLOAD_TOKEN_INVALID" } });
    expect(await allCourses()).toEqual([]);
  });

  it("stays usable after a refused file, which saves nothing", async () => {
    const token = await allowedToken();
    const broken = await upload({ token, body: JSON.stringify({ ...SAMPLE_JSON, course: { ...SAMPLE_MANIFEST, title: "" } }) });
    expect(broken).toMatchObject({ status: 400, body: { code: "COURSE_FILE_INVALID", data: { problems: [{ code: "FIELD_INVALID" }] } } });
    expect((await upload({ token, body: "nope", type: "text/plain" })).status).toBe(415);
    expect((await upload({ token, headers: { "content-length": String(11 * 1024 * 1024) } })).status).toBe(413);
    expect((await upload({ token, body: new Uint8Array([1, 2]), type: "application/zip" })).status).toBe(400);
    expect(await allCourses()).toEqual([]);
    expect((await upload({ token })).status).toBe(201);
  });

  it("is never a sign-in: Better Auth has no session for it and /rpc takes no Authorization header", async () => {
    const token = await allowedToken();
    const auth = createTestAuth({ db });
    for (const headers of [{ authorization: `Bearer ${token}` }, { cookie: `better-auth.session_token=${token}` }] as Record<string, string>[]) {
      const session = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/get-session`, { headers }));
      expect(await session.json()).toBeNull();
      expect(await auth.api.getSession({ headers: new Headers(headers) })).toBeNull();
    }
  });

  it("is read from the Authorization header only", async () => {
    const token = await allowedToken();
    for (const headers of [{ cookie: `token=${token}` }, { "x-api-key": token }, { authorization: token }] as Record<string, string>[]) {
      expect((await upload({ headers })).status).toBe(401);
    }
  });

  it("is refused with 403 once its approver is no longer an active author, also when that happens during the upload", async () => {
    const revoke = () => db.update(user).set({ authorStatus: "revoked" }).where(eq(user.id, TEST_AUTHOR_ID));
    const token = await allowedToken();
    expect(await upload({ token, meanwhile: revoke })).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
    expect(await upload({ token })).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
    expect(await allCourses()).toEqual([]);
    expect((await grantRow()).status).toBe("approved");
  });

  it("is refused with 403 once its approver is suspended, also when that happens during the upload (M28)", async () => {
    const suspend = () => db.update(user).set({ suspendedAt: new Date(), suspendedReason: "Spam", suspendedBy: "admin" }).where(eq(user.id, TEST_AUTHOR_ID));
    const token = await allowedToken();
    expect(await upload({ token, meanwhile: suspend })).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
    expect(await upload({ token })).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
    expect(await allCourses()).toEqual([]);
  });

  it("goes with its approver's account, and with its target course", async () => {
    const { courseId } = await buildPublishableCourse({ db });
    const token = await allowedToken({ courseId, ...toExpected(await versionOf(courseId)) });
    await db.delete(courses).where(eq(courses.id, courseId));
    expect((await upload({ token })).status).toBe(401);
    const { userCode } = await newCode();
    await decide({ call: "approve", actor: OTHER_AUTHOR, input: { userCode, target: "new" } });
    await db.delete(user).where(eq(user.id, "author-2"));
    expect(await db.select().from(deviceGrants).all()).toEqual([]);
  });
});

const toExpected = (options: { version: number }) => ({ expectedVersion: options.version });

describe("updating a course", () => {
  it("replaces the author's draft, which keeps its id", async () => {
    const { courseId } = await buildPublishableCourse({ db });
    const { version } = await versionOf(courseId);
    const response = await upload({ token: await allowedToken({ courseId, expectedVersion: version }) });
    expect(response).toMatchObject({ status: 201, body: { courseId, version: expect.any(Number), editUrl: `/author/courses/${courseId}` } });
    const saved = (response.body as { version: number }).version;
    expect(saved).toBeGreaterThan(version);
    expect(await allCourses()).toMatchObject([{ id: courseId, summary: SAMPLE_MANIFEST.summary, status: "draft", version: saved }]);
    const [audit] = await db.select().from(auditEvents).where(eq(auditEvents.action, "course.replace")).all();
    expect(JSON.parse(audit!.metadataJson)).toMatchObject({ via: "device", grantId: (await grantRow()).id });
  });

  it("writes a live course's private update; learners' course stays as it was", async () => {
    const { courseId, version } = await liveCourse();
    const before = await db.select().from(courses).where(eq(courses.id, courseId)).get();
    const response = await upload({ token: await allowedToken({ courseId, expectedVersion: version }) });
    expect(response).toMatchObject({ status: 201, body: { courseId } });
    const after = await db.select().from(courses).where(eq(courses.id, courseId)).get();
    expect(after).toMatchObject({ status: "published", summary: before!.summary, publishedAt: before!.publishedAt });
    expect(await db.select().from(courseUpdates).all()).toMatchObject([{ courseId, summary: SAMPLE_MANIFEST.summary }]);
  });

  it("409 when the course changed after Allow, without the current version; nothing changes and the token isn't used", async () => {
    const { courseId } = await buildPublishableCourse({ db });
    const { version } = await versionOf(courseId);
    const token = await allowedToken({ courseId, expectedVersion: version });
    const { summary, description, categoryId } = await getCourseView({ db, actorId: TEST_AUTHOR_ID, id: courseId });
    await updateCourse({ ...authorContext(db), input: { id: courseId, expectedVersion: version, title: "Edited", summary, description, categoryId } });
    const response = await upload({ token });
    expect(response).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT" } });
    expect(bodyOf(response).data).toEqual({ requestId: "request-1" });
    expect(await allCourses()).toMatchObject([{ title: "Edited" }]);
    expect((await grantRow()).status).toBe("approved");
  });

  it("409 when an update was started after Allow, even one with the same number as the version allowed", async () => {
    const { courseId, version } = await liveCourse();
    const token = await allowedToken({ courseId, expectedVersion: version });
    await startCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: version } });
    await db.update(courseUpdates).set({ version });
    expect(await upload({ token })).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT" } });
  });

  it("403 when the course isn't the approver's any more", async () => {
    const { courseId } = await buildPublishableCourse({ db });
    const token = await allowedToken({ courseId, ...toExpected(await versionOf(courseId)) });
    await db.update(courses).set({ ownerId: "author-2" }).where(eq(courses.id, courseId));
    expect(await upload({ token })).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
    expect((await allCourses())[0]!.summary).not.toBe(SAMPLE_MANIFEST.summary);
  });
});

it("a failure logs the grant's id and never a code or token", async () => {
  const lines = vi.spyOn(console, "error").mockImplementation(() => {});
  const { deviceCode, userCode } = await newCode();
  await decide({ call: "approve", input: { userCode, target: "new" } });
  const { uploadToken } = (await poll(deviceCode)).body as { uploadToken: string };
  memory.store.put = async () => {
    throw new Error("R2 is down");
  };
  expect(await upload({ token: uploadToken })).toMatchObject({ status: 500, body: { code: "INTERNAL" } });
  const logged = JSON.stringify(lines.mock.calls);
  expect(logged).toContain((await grantRow()).id);
  for (const secret of [deviceCode, userCode, uploadToken, uploadToken.slice(4)]) expect(logged).not.toContain(secret);
});
