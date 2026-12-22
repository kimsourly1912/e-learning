import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { inferRPCMethodFromContractRouter } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import { beforeEach, describe, expect, it } from "vitest";
import { contract } from "#shared/contracts";
import { POLICIES } from "#server/auth/policies";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { testContext } from "#server/testing/rpc";
import type { Db } from "#server/utils/db";
import { publishCourse } from "#server/features/courses/courses.service";
import { publicLessonPath } from "#shared/utils/lesson-pages";
import { authorContext, buildPublishableCourse, errorOf } from "./fixtures";

// The public procedures through the real router and the app's own client setup: a visitor (no session) may call
// them, they go as GET, and the 40-character search limit is checked on the server.

let db: Db;
const methods: string[] = [];

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  methods.length = 0;
});

function visitorClient() {
  const handler = createRpcHandler({ router, policies: POLICIES });
  const link = new RPCLink({
    url: "http://localhost/rpc",
    method: inferRPCMethodFromContractRouter(contract),
    fetch: async (request) => {
      methods.push((request as Request).method);
      const { response } = await handler.handle(request as Request, { prefix: "/rpc", context: testContext({ db }) });
      return response ?? new Response(null, { status: 404 });
    },
  });
  return createORPCClient<ContractRouterClient<typeof contract>>(link);
}

async function publishOne(key: string) {
  const course = await buildPublishableCourse(db, { key });
  await publishCourse({ ...authorContext(db), input: { id: course.courseId, expectedVersion: course.version } });
  return course;
}

describe("public procedures", () => {
  it("serve a visitor over GET", async () => {
    const course = await publishOne("open-course");
    const rpc = visitorClient();

    const catalog = await rpc.catalog.list({});
    expect(catalog.courses.map((card) => card.id)).toEqual([course.courseId]);
    const page = await rpc.course.getPublic({ id: course.courseId });
    expect(page.title).toBe("Intro to SQL");
    // M16: a document lesson's public page, for a visitor too.
    const lesson = await rpc.lesson.getPublic({ courseId: course.courseId, lessonId: course.documentId });
    expect(lesson).toMatchObject({ canonicalPath: publicLessonPath({ courseId: course.courseId, lessonId: course.documentId }), lesson: { title: "Reading" } });
    expect(methods).toEqual(["GET", "GET", "GET"]);
  });

  it("refuses a 41-character search and accepts 40", async () => {
    const rpc = visitorClient();
    expect(await errorOf(rpc.catalog.list({ q: "a".repeat(41) }))).toMatchObject({ code: "VALIDATION_FAILED", status: 400 });
    expect((await rpc.catalog.list({ q: "a".repeat(40) })).courses).toEqual([]);
  });

  it("refuses a malformed category or id, a slug included", async () => {
    const rpc = visitorClient();
    expect(await errorOf(rpc.catalog.list({ category: "Not A Slug" }))).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await errorOf(rpc.course.getPublic({ id: "../etc" }))).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await errorOf(rpc.course.getPublic({ id: "course-open-course" }))).toMatchObject({ code: "VALIDATION_FAILED", status: 400 });
    const lessonId = "01890000-0000-7000-8000-000000000000";
    expect(await errorOf(rpc.lesson.getPublic({ courseId: "sql", lessonId }))).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("refuses a GET to an author procedure (only GET procedures may be called with GET)", async () => {
    const handler = createRpcHandler({ router, policies: POLICIES });
    const request = new Request(`http://localhost/rpc/course/list?data=${encodeURIComponent(JSON.stringify({ json: {} }))}`);
    const owner = { kind: "user", userId: "author-1", emailVerified: true, isAdmin: false, isAuthor: true } as const;
    const { response } = await handler.handle(request, { prefix: "/rpc", context: testContext({ db, actor: owner }) });
    expect(response?.status).toBe(405);
  });
});
