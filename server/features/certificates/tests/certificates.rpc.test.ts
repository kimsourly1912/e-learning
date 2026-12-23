import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { inferRPCMethodFromContractRouter } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import { beforeEach, describe, expect, it } from "vitest";
import { contract } from "#shared/contracts";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import type { Db } from "#server/utils/db";
import { finishLessons, newExamLearner, setCertificateName, T0 } from "#server/features/exams/tests/fixtures";
import { AUTHOR, issueCertificate, VISITOR } from "./fixtures";

// The certificate procedures through the real router and policies, with the app's own client setup (GET for the
// public verify read, as the server-rendered page sends it).

/** Owns no course and has just signed in. */
const ADMIN: Actor = { kind: "user", userId: "site-admin", emailVerified: true, isAdmin: true, isAuthor: false, signedInAt: Date.now() };

let db: Db;
const handler = createRpcHandler({ router, policies: POLICIES });
const methods: string[] = [];

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  methods.length = 0;
});

function clientFor(actor: Actor) {
  const link = new RPCLink({
    url: "http://localhost/rpc",
    method: inferRPCMethodFromContractRouter(contract),
    fetch: async (request) => {
      methods.push((request as Request).method);
      const { response } = await handler.handle(request as Request, { prefix: "/rpc", context: testContext({ db, actor }) });
      return response ?? new Response(null, { status: 404 });
    },
  });
  return createORPCClient<ContractRouterClient<typeof contract>>(link);
}

describe("certificate procedures", () => {
  it("verify is open to a visitor, goes as GET, and gives the not found error for an unknown id", async () => {
    const { certificate, course } = await issueCertificate({ db, key: "rpc-cert-1", userId: "rpc-cert-learner-1", name: "Dara Sok" });
    const visitor = clientFor(VISITOR);
    expect(await visitor.certificate.verify({ certificateId: certificate.id })).toMatchObject({ status: "valid", fullName: "Dara Sok", courseId: course.courseId });
    expect(methods).toEqual(["GET"]);
    await expect(visitor.certificate.verify({ certificateId: "nope" })).rejects.toMatchObject({ code: "CERTIFICATE_NOT_FOUND", status: 404 });
  });

  it("refuses a visitor with 401 on download and listMine, and a learner and the course's author with 403 on admin.certificate.fixName", async () => {
    const { certificate, learner } = await issueCertificate({ db, key: "rpc-cert-2", userId: "rpc-cert-learner-2" });
    for (const path of ["certificate/download", "certificate/listMine"]) {
      const result = await callRpc({ handler, context: testContext({ db }), path, input: { certificateId: certificate.id } });
      expect([path, result.status, result.body.code]).toEqual([path, 401, "UNAUTHENTICATED"]);
    }
    const asVisitor = await callRpc({ handler, context: testContext({ db }), path: "admin/certificate/fixName", input: { nonsense: true } });
    expect([asVisitor.status, asVisitor.body.code]).toEqual([401, "UNAUTHENTICATED"]);
    const asLearner = await callRpc({
      handler,
      context: testContext({ db, actor: learner }),
      path: "admin/certificate/fixName",
      input: { certificateId: certificate.id, expectedVersion: 1, fullName: "Dara Soc" },
    });
    expect([asLearner.status, asLearner.body.code]).toEqual([403, "FORBIDDEN"]);
    const input = { certificateId: certificate.id, expectedVersion: 1, fullName: "Dara Soc" };
    await expect(clientFor(AUTHOR).admin.certificate.fixName(input)).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    // An admin who signed in over 24 hours ago signs in again first.
    await expect(clientFor({ ...ADMIN, signedInAt: Date.now() - 25 * 60 * 60 * 1000 }).admin.certificate.fixName(input)).rejects.toMatchObject({ code: "REAUTH_REQUIRED", status: 403 });
    expect((await clientFor(VISITOR).certificate.verify({ certificateId: certificate.id })).fullName).toBe("Dara Sok");
  });

  it("download gives the owner a PDF and another learner the 404", async () => {
    const { certificate, learner } = await issueCertificate({ db, key: "rpc-cert-3", userId: "rpc-cert-learner-3" });
    const file = await clientFor(learner).certificate.download({ certificateId: certificate.id });
    expect(new TextDecoder().decode(new Uint8Array(await file.arrayBuffer()).slice(0, 5))).toBe("%PDF-");

    const other: Actor = { kind: "user", userId: "someone-else", emailVerified: true, isAdmin: false, isAuthor: false };
    await expect(clientFor(other).certificate.download({ certificateId: certificate.id })).rejects.toMatchObject({ code: "CERTIFICATE_NOT_FOUND", status: 404 });
  });

  it("fixName is the admin's, for any author's course: it normalizes the name, refuses non-Latin letters, and listMine then shows the fix", async () => {
    const { certificate, learner } = await issueCertificate({ db, key: "rpc-cert-4", userId: "rpc-cert-learner-4", name: "Jhon Smith" });
    const admin = clientFor(ADMIN);
    await expect(admin.admin.certificate.fixName({ certificateId: certificate.id, expectedVersion: 1, fullName: "សុខ ដារា" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const fixed = await admin.admin.certificate.fixName({ certificateId: certificate.id, expectedVersion: 1, fullName: "  John   Smith " });
    expect(fixed).toMatchObject({ fullName: "John Smith", version: 2 });
    await expect(admin.admin.certificate.fixName({ certificateId: certificate.id, expectedVersion: 1, fullName: "John Smyth" })).rejects.toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: 2 } });
    expect((await clientFor(learner).certificate.listMine()).certificates).toMatchObject([{ id: certificate.id, fullName: "John Smith" }]);
  });

  it("claim (M21) refuses a visitor with 401 and the author with 403; a learner gets the certificate through the router", async () => {
    const { course, learner, userId } = await newExamLearner({
      db,
      key: "rpc-claim-1",
      userId: "rpc-claim-learner-1",
      examEnabled: false,
    });
    await finishLessons({ db, actor: learner, course, now: T0 });
    await setCertificateName({ db, userId, now: T0 });
    const input = { courseId: course.courseId };
    const asVisitor = await callRpc({ handler, context: testContext({ db }), path: "certificate/claim", input });
    expect([asVisitor.status, asVisitor.body.code]).toEqual([401, "UNAUTHENTICATED"]);
    await expect(clientFor(AUTHOR).certificate.claim(input)).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    await expect(clientFor(learner).certificate.claim({ courseId: "not-an-id" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const claimed = await clientFor(learner).certificate.claim(input);
    expect(claimed).toMatchObject({ fullName: "Dara Sok", courseTitle: "Intro to SQL" });
    expect(await clientFor(VISITOR).certificate.verify({ certificateId: claimed.id })).toMatchObject({ earnedBy: "lessons" });
  });

  it("profile.update refuses another certificate name with 409 once a certificate exists", async () => {
    const { learner } = await issueCertificate({ db, key: "rpc-cert-5", userId: "rpc-cert-learner-5", name: "Dara Sok" });
    const me = clientFor(learner);
    const profile = await me.profile.get();
    await expect(me.profile.update({ expectedVersion: profile.version, certificateName: "Dara Soc" })).rejects.toMatchObject({ code: "CERTIFICATE_NAME_LOCKED", status: 409 });
  });
});
