import { describe, expect, it } from "vitest";
import type { Actor, ApiKeyActor } from "#server/auth/actor";
import { anyone, author, keyScope, POLICIES, signedIn, verifiedLearner } from "#server/auth/policies";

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

describe("API key actors (M22, decision 0058)", () => {
  const importKey: ApiKeyActor = { kind: "apiKey", userId: "u3", keyId: "k1", scopes: ["course:import"], isAuthor: true };
  const bothKey: ApiKeyActor = { ...importKey, scopes: ["course:import", "course:replace"] };
  const exAuthorKey: ApiKeyActor = { ...bothKey, isAuthor: false };

  it("keyScope allows only a key actor with that exact scope whose user is still the author", () => {
    const replace = keyScope("course:replace");
    expect([importKey, bothKey, exAuthorKey].map(replace)).toEqual(["forbidden", "allow", "forbidden"]);
    expect([visitor, learner, owner].map(replace)).toEqual(["unauthenticated", "unauthenticated", "unauthenticated"]);
    // No wildcard or prefix: a scope that merely starts with the right word is not it.
    expect(replace({ ...importKey, scopes: ["course:replace:all" as never, "course:*" as never] })).toBe("forbidden");
  });

  it("the API's two policies use the two scopes", () => {
    expect(POLICIES["api.course.import"](importKey)).toBe("allow");
    expect(POLICIES["api.course.replace"](importKey)).toBe("forbidden");
    expect(POLICIES["api.course.replace"](bothKey)).toBe("allow");
  });

  it("every other policy refuses a key actor with every scope, except the anyone ones", () => {
    const keyPolicies = new Set(["api.course.import", "api.course.replace"]);
    const allowed = Object.entries(POLICIES)
      .filter(([name]) => !keyPolicies.has(name))
      .filter(([, check]) => check(bothKey) === "allow")
      .map(([name]) => name);
    const anyoneNames = Object.entries(POLICIES).filter(([, check]) => check === anyone).map(([name]) => name);
    expect(allowed.sort()).toEqual(anyoneNames.sort());
    // And a key never reaches those either: /rpc builds its actor from the session only (auth tests).
  });
});

