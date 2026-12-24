import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { user } from "#server/db/schema/auth";
import { authorApplications } from "#server/db/schema/authors";
import { courses } from "#server/db/schema/courses";
import { courseReports, nicknameReports } from "#server/db/schema/reports";
import { buildLearnerCourse, newLearner, unpublish } from "#server/features/progress/tests/fixtures";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb, createTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

const handler = createRpcHandler({ router, policies: POLICIES });
const ADMIN: Actor = { kind: "user", userId: "admin-1", emailVerified: true, isAdmin: true, isAuthor: false };
const overview = (db: Db, actor: Actor = ADMIN) => callRpc({ handler, context: testContext({ db, actor }), path: "admin/stats/overview" });

it("counts nothing on an empty site", async () => {
  const { db } = await createTestDb();
  expect(await overview(db)).toEqual({
    status: 200,
    body: {
      accounts: { total: 0, verified: 0, admins: 0, activeAuthors: 0, revokedAuthors: 0, suspended: 0 },
      courses: { draft: 0, published: 0, unpublished: 0, takenDown: 0, openToLearners: 0 },
      learners: 0, certificates: 0, pendingApplications: 0, openNicknameReports: 0, openCourseReports: 0,
    },
  });
});

it("counts accounts, courses, learners, requests and open reports", async () => {
  const { db } = await createAuthorTestDb();
  await insertTestUser({ db, id: "admin-1", emailVerified: true });
  await db.update(user).set({ isAdmin: true }).where(eq(user.id, "admin-1"));
  const learner = await newLearner({ db, id: "learner" });
  await newLearner({ db, id: "unverified", emailVerified: false });
  await newLearner({ db, id: "former" });
  await db.update(user).set({ authorStatus: "revoked", suspendedAt: new Date(5), suspendedBy: "admin-1" }).where(eq(user.id, "former"));

  await buildLearnerCourse({ db, key: "draft", publish: false });
  const [one, two, closed, down] = [
    await buildLearnerCourse({ db, key: "one" }), await buildLearnerCourse({ db, key: "two" }), await buildLearnerCourse({ db, key: "closed" }), await buildLearnerCourse({ db, key: "down" }),
  ];
  for (const { courseId, videoId } of [one, two]) {
    expect((await callRpc({ handler, context: testContext({ db, actor: learner }), path: "learn/openLesson", input: { courseId, lessonId: videoId } })).status).toBe(200);
  }
  await unpublish({ db, courseId: closed.courseId });
  await db.update(courses).set({ takenDownAt: 5, takedownReason: "Copied", takenDownBy: "admin-1" }).where(eq(courses.id, down.courseId));

  const application = { publicName: "Dara", teaches: "SQL", createdAt: 1, updatedAt: 1 };
  await db.insert(authorApplications).values([{ ...application, id: "a1", userId: "learner" }, { ...application, id: "a2", userId: "unverified", status: "withdrawn" }]);
  const dismissed = { status: "dismissed", resolvedAt: 2, resolvedBy: "admin-1" } as const;
  const report = { reporterUserId: "learner", reason: "spam", createdAt: 1 } as const;
  await db.insert(courseReports).values([{ ...report, id: "r1", courseId: one.courseId }, { ...report, id: "r2", courseId: two.courseId }, { ...report, id: "r3", courseId: two.courseId, ...dismissed }]);
  await db.insert(nicknameReports).values({ id: "n1", reportedUserId: "former", reporterUserId: "learner", nickname: "Rude", createdAt: 1 });

  expect((await overview(db)).body).toEqual({
    accounts: { total: 5, verified: 4, admins: 1, activeAuthors: 1, revokedAuthors: 1, suspended: 1 },
    // Open to learners leaves out the draft, the unpublished one and the one taken down.
    courses: { draft: 1, published: 3, unpublished: 1, takenDown: 1, openToLearners: 2 },
    learners: 1, certificates: 0, pendingApplications: 1, openNicknameReports: 1, openCourseReports: 2,
  });

  expect((await overview(db, { kind: "visitor" })).status).toBe(401);
  for (const actor of [learner, { kind: "user", userId: "author-1", emailVerified: true, isAdmin: false, isAuthor: true } as Actor]) expect((await overview(db, actor)).status).toBe(403);
});

it.each([
  ["revoked", { authorStatus: "revoked" }],
  ["suspended", { suspendedAt: new Date(5), suspendedBy: "admin-1" }],
] as const)("doesn't count a published course as open to learners when its author is %s", async (_name, change) => {
  const { db } = await createAuthorTestDb();
  await insertTestUser({ db, id: "admin-1", emailVerified: true });
  await buildLearnerCourse({ db, key: "one" });
  expect((await overview(db)).body).toMatchObject({ courses: { published: 1, openToLearners: 1 } });
  await db.update(user).set(change).where(eq(user.id, "author-1"));
  expect((await overview(db)).body).toMatchObject({ courses: { published: 1, openToLearners: 0 } });
});
