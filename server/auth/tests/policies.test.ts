import { describe, expect, it } from "vitest";
import type { Actor, ApiKeyActor, DeviceActor } from "#server/auth/actor";
import { admin, adminRecent, anyone, author, authorApplicant, deviceUpload, keyScope, POLICIES, signedIn, verifiedLearner } from "#server/auth/policies";

const visitor: Actor = { kind: "visitor" };
const unverified: Actor = { kind: "user", userId: "u1", emailVerified: false, isAdmin: false, isAuthor: false };
const learner: Actor = { kind: "user", userId: "u2", emailVerified: true, isAdmin: false, isAuthor: false };
const owner: Actor = { kind: "user", userId: "u3", emailVerified: true, isAdmin: false, isAuthor: true };
const siteAdmin: Actor = { kind: "user", userId: "u4", emailVerified: true, isAdmin: true, isAuthor: false };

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

  it("author allows only an active author: being admin is not enough", () => {
    expect([visitor, learner, siteAdmin, owner].map(author)).toEqual(["unauthenticated", "forbidden", "forbidden", "allow"]);
  });

  it("admin allows only an admin: being an author is not enough", () => {
    expect([visitor, learner, owner, siteAdmin].map(admin)).toEqual(["unauthenticated", "forbidden", "forbidden", "allow"]);
  });

  it("authorApplicant needs a verified email and an account that was never an author", () => {
    expect([visitor, { ...learner, canApplyAsAuthor: true }, { ...unverified, canApplyAsAuthor: true }].map(authorApplicant))
      .toEqual(["unauthenticated", "allow", "email_not_verified"]);
    // Active and revoked authors, and an actor that doesn't say.
    expect([{ ...learner, canApplyAsAuthor: false }, learner].map(authorApplicant)).toEqual(["forbidden", "forbidden"]);
  });

  it("the admin policy guards exactly the admin calls and the category writes", () => {
    const names = Object.entries(POLICIES).filter(([, check]) => check === admin).map(([name]) => name);
    expect(names.sort()).toEqual([
      "admin.application.approve", "admin.application.get", "admin.application.list", "admin.application.reject", "admin.audit.list",
      "admin.author.grant", "admin.author.lookup", "admin.category.list", "admin.course.list", "admin.courseReport.dismiss", "admin.courseReport.list", "admin.stats.overview",
      "admin.user.get", "admin.user.list",
      "category.create", "category.delete", "category.reorder", "category.update", "report.listOpen", "report.resolve",
    ]);
  });

  it("adminRecent allows only an admin who signed in within the last 24 hours, and guards what the admin does to others (M28)", () => {
    const now = Date.now();
    const signedInAgo = (ms: number): Actor => ({ ...siteAdmin, signedInAt: now - ms }) as Actor;
    const hour = 60 * 60 * 1000;
    expect([visitor, learner, { ...owner, signedInAt: now } as Actor].map(adminRecent)).toEqual(["unauthenticated", "forbidden", "forbidden"]);
    // The last one is an actor that doesn't say when it signed in.
    expect([signedInAgo(0), signedInAgo(23 * hour), signedInAgo(24 * hour + 1000), siteAdmin].map(adminRecent)).toEqual(["allow", "allow", "reauth_required", "reauth_required"]);
    const names = Object.entries(POLICIES).filter(([, check]) => check === adminRecent).map(([name]) => name);
    expect(names.sort()).toEqual([
      "admin.author.restore", "admin.author.revoke", "admin.certificate.fixName", "admin.course.restore", "admin.course.takeDown", "admin.user.suspend", "admin.user.unsuspend",
    ]);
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

  it("the API's three policies use the two scopes: the list needs replace", () => {
    expect(POLICIES["api.course.import"](importKey)).toBe("allow");
    for (const name of ["api.course.list", "api.course.replace"] as const) {
      expect(POLICIES[name](importKey), name).toBe("forbidden");
      expect(POLICIES[name](bothKey), name).toBe("allow");
    }
  });

  it("every other policy refuses a key actor with every scope, except the anyone ones", () => {
    const keyPolicies = new Set(["api.course.list", "api.course.import", "api.course.replace"]);
    const allowed = Object.entries(POLICIES)
      .filter(([name]) => !keyPolicies.has(name))
      .filter(([, check]) => check(bothKey) === "allow")
      .map(([name]) => name);
    const anyoneNames = Object.entries(POLICIES).filter(([, check]) => check === anyone).map(([name]) => name);
    expect(allowed.sort()).toEqual(anyoneNames.sort());
    // And a key never reaches those either: /rpc builds its actor from the session only (auth tests).
  });
});

describe("device upload actors (M26, decision 0066)", () => {
  const upload: DeviceActor = { kind: "device", userId: "u3", grantId: "g1", isAuthor: true, target: null };

  it("deviceUpload allows only an upload whose approver is still an author; no session and no key passes", () => {
    const key: ApiKeyActor = { kind: "apiKey", userId: "u3", keyId: "k1", scopes: ["course:import", "course:replace"], isAuthor: true };
    expect([upload, { ...upload, isAuthor: false }].map(deviceUpload)).toEqual(["allow", "forbidden"]);
    expect([visitor, learner, owner, siteAdmin, key].map(deviceUpload)).toEqual(Array.from({ length: 5 }, () => "unauthenticated"));
    expect(POLICIES["api.course.upload"]).toBe(deviceUpload);
  });

  it("every other policy refuses an upload actor, except the anyone ones", () => {
    const allowed = Object.entries(POLICIES).filter(([, check]) => check(upload) === "allow").map(([name]) => name);
    const anyoneNames = Object.entries(POLICIES).filter(([, check]) => check === anyone).map(([name]) => name);
    expect(allowed.sort()).toEqual([...anyoneNames, "api.course.upload"].sort());
  });
});

