import { describe, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { anyone, author, signedIn, verifiedLearner } from "#server/auth/policies";

const visitor: Actor = { kind: "visitor" };
const unverified: Actor = { kind: "user", userId: "u1", emailVerified: false, isAuthor: false };
const learner: Actor = { kind: "user", userId: "u2", emailVerified: true, isAuthor: false };
const owner: Actor = { kind: "user", userId: "u3", emailVerified: true, isAuthor: true };

describe("access rules", () => {
  it("anyone allows everyone", () => {
    expect([visitor, unverified, learner, owner].map(() => anyone())).toEqual(["allow", "allow", "allow", "allow"]);
  });

  it("signedIn refuses visitors", () => {
    expect([visitor, unverified, learner].map(signedIn)).toEqual(["unauthenticated", "allow", "allow"]);
  });

  it("verifiedLearner needs a verified email", () => {
    expect([visitor, unverified, learner].map(verifiedLearner)).toEqual(["unauthenticated", "email_not_verified", "allow"]);
  });

  it("author allows only the owner", () => {
    expect([visitor, learner, owner].map(author)).toEqual(["unauthenticated", "forbidden", "allow"]);
  });
});
