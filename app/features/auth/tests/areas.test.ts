import { describe, expect, it } from "vitest";
import { areaOf, canOpenArea, googleCallbackPath, landingPath } from "~/features/auth/utils/areas";
import { guestPageRedirect } from "~/features/auth/utils/guest-pages";

const admin = { isAdmin: true, authorStatus: "none" };
const author = { isAdmin: false, authorStatus: "active" };
const learner = { isAdmin: false, authorStatus: "none" };

describe("areas", () => {
  it("knows an area by its first path part only", () => {
    for (const path of ["/admin", "/admin/users?page=2", "/ADMIN/audit", "/admin#top"]) expect(areaOf(path), path).toBe("admin");
    expect(areaOf("/author/courses/1")).toBe("author");
    for (const path of ["/", "/administrators", "/authors", "/courses/admin"]) expect(areaOf(path), path).toBeNull();
  });

  it("opens an area only for its accounts, and for nobody when the answer doesn't say", () => {
    expect([admin, author, learner, {}].map((user) => canOpenArea({ area: "admin", user }))).toEqual([true, false, false, false]);
    expect([admin, author, learner, {}].map((user) => canOpenArea({ area: "author", user }))).toEqual([false, true, false, false]);
    expect(canOpenArea({ area: "author", user: { authorStatus: "revoked" } })).toBe(false);
    expect(canOpenArea({ area: "admin", user: { isAdmin: "true" } })).toBe(false);
  });
});

describe("after a sign-in", () => {
  it("doesn't follow the previous account's address into an area this one can't open", () => {
    expect(landingPath({ returnTo: "/admin/reports", user: learner })).toBe("/");
    expect(landingPath({ returnTo: "/admin/reports", user: author })).toBe("/");
    expect(landingPath({ returnTo: "/author", user: learner })).toBe("/");
    expect(landingPath({ returnTo: "/admin/reports?tab=nicknames", user: admin })).toBe("/admin/reports?tab=nicknames");
    expect(landingPath({ returnTo: "/settings", user: learner })).toBe("/settings");
    expect(landingPath({ returnTo: "//evil.example", user: admin })).toBe("/");
    // No answer: the area's guard decides.
    expect(landingPath({ returnTo: "/admin", user: undefined })).toBe("/admin");
  });

  it("brings Google back through the sign-in page for an area, which then decides the same way", () => {
    expect(googleCallbackPath("/settings")).toBe("/settings");
    const { path, query } = useRouter().resolve(googleCallbackPath("/admin/users?page=2"));
    expect(path).toBe("/sign-in");
    expect(guestPageRedirect({ path, query, user: { emailVerified: true, ...admin } })).toBe("/admin/users?page=2");
    expect(guestPageRedirect({ path, query, user: { emailVerified: true, ...learner } })).toBe("/");
  });
});
