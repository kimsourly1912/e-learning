import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";
import { beforeEach, describe, expect, it } from "vitest";
import type { contract } from "#shared/contracts";
import { POLICIES } from "#server/auth/policies";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { testContext } from "#server/testing/rpc";
import type { Db } from "#server/utils/db";
import { PDF_BYTES, PNG_BYTES } from "./fixtures";

// The author area through the real router and the app's own oRPC client, files included (multipart).

const owner = { kind: "user", userId: "author-1", emailVerified: true, isAuthor: true } as const;
let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

function clientFor(files = createMemoryFileStore()) {
  const handler = createRpcHandler({ router, policies: POLICIES });
  const link = new RPCLink({
    url: "http://localhost/rpc",
    fetch: async (request) => {
      const { response } = await handler.handle(request as Request, { prefix: "/rpc", context: testContext({ db, actor: owner, files: files.store }) });
      return response ?? new Response(null, { status: 404 });
    },
  });
  return { client: createORPCClient<ContractRouterClient<typeof contract>>(link), files };
}

describe("author procedures over RPC", () => {
  it("builds a draft course with two sections, a video lesson and a document lesson with a PDF, and reorders", async () => {
    const { client, files } = clientFor();
    const course = await client.course.create({ title: "Intro to SQL", slug: "intro-sql" });
    await client.section.create({ courseId: course.id, title: "Basics" });
    const withSections = await client.section.create({ courseId: course.id, title: "Queries" });
    const [basics, queries] = withSections.sections;

    await client.lesson.create({ type: "video", sectionId: basics!.id, title: "Welcome", durationSeconds: 300, video: { source: "youtube", ref: "dQw4w9WgXcQ" } });
    const document = await client.lesson.create({ type: "document", sectionId: queries!.id, title: "Select", durationSeconds: 600 });
    const withPdf = await client.lesson.uploadPdf({ id: document.id, expectedVersion: 1, file: new File([PDF_BYTES], "notes.pdf", { type: "application/pdf" }) });
    expect(withPdf.pdfUrl).toMatch(/^\/files\/lesson-pdfs\//);
    const withCover = await client.course.uploadCover({ id: course.id, expectedVersion: withSections.version, file: new File([PNG_BYTES], "c.png", { type: "image/png" }) });
    expect(files.files.size).toBe(2);

    const reordered = await client.section.reorder({ courseId: course.id, expectedVersion: withCover.version, sectionIds: [queries!.id, basics!.id] });
    expect(reordered.sections.map((section) => [section.title, section.lessons.map((lesson) => lesson.title)])).toEqual([
      ["Queries", ["Select"]],
      ["Basics", ["Welcome"]],
    ]);
  });

  it("an older tab's save gets a 409 the client can read", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "SQL", slug: "sql" });
    const input = { id: course.id, expectedVersion: 1, title: "SQL", slug: "sql", summary: "", description: "", categoryId: null };
    await client.course.update(input);
    await expect(client.course.update({ ...input, title: "Old tab" })).rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
  });

  it("refuses a too-large or wrongly typed upload at validation", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "SQL", slug: "sql" });
    const big = new File([new Uint8Array(3 * 1024 * 1024)], "big.png", { type: "image/png" });
    await expect(client.course.uploadCover({ id: course.id, expectedVersion: 1, file: big })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const svg = new File(["<svg/>"], "x.svg", { type: "image/svg+xml" });
    await expect(client.course.uploadCover({ id: course.id, expectedVersion: 1, file: svg })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("refuses unknown fields such as accessType", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "SQL", slug: "sql" });
    const input = { id: course.id, expectedVersion: 1, title: "SQL", slug: "sql", summary: "", description: "", categoryId: null, accessType: "paid" };
    // accessType is not an input: v1 courses are always free.
    await expect(client.course.update(input)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
