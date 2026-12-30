import { mockNuxtImport } from "@nuxt/test-utils/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import admin from "~/middleware/admin";
import author from "~/middleware/author";
import guest from "~/middleware/guest";
import signedIn from "~/middleware/signed-in";
import { readSignedInHint, writeSignedInHint } from "~/features/auth";

const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);
const abort = vi.hoisted(() => vi.fn());
mockNuxtImport("abortNavigation", () => abort);

const getSession = vi.hoisted(() => vi.fn());
vi.mock("~/features/auth/utils/auth-client", () => ({ authClient: { getSession } }));
const answer = (value: unknown) => getSession.mockResolvedValue(value);
const visitor = { data: null, error: null };
const learner = { data: { user: { emailVerified: true } }, error: null };
const noAnswer = { data: null, error: { status: 500 } };

interface RunOptions {
  middleware: typeof guest;
  address: string;
  from?: string;
}

async function run(options: RunOptions) {
  const { middleware, address, from = address } = options;
  const { resolve } = useRouter();
  await middleware(resolve(address) as never, resolve(from) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  useState("auth:signed-in").value = false;
  useState("auth:signed-in-known").value = false;
  useState("auth:opened-area").value = null;
  writeSignedInHint(false);
});

describe("signed-in", () => {
  it("sends a visitor to sign in, then back to the full address", async () => {
    answer(visitor);
    await run({ middleware: signedIn, address: "/author/courses/1?tab=exam" });
    expect(navigate).toHaveBeenCalledWith({ path: "/sign-in", query: { returnTo: "/author/courses/1?tab=exam" } }, { external: true, replace: true });
  });

  it("asks the server before turning away a browser with no hint", async () => {
    answer(learner);
    await run({ middleware: signedIn, address: "/settings" });
    expect(navigate).not.toHaveBeenCalled();
    expect(readSignedInHint()).toBe(true);
  });

  it("goes straight in when the hint says signed in", async () => {
    writeSignedInHint(true);
    await run({ middleware: signedIn, address: "/settings" });
    expect(getSession).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("opens the page when the check gets no answer", async () => {
    answer(noAnswer);
    await run({ middleware: signedIn, address: "/settings" });
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("the admin and author areas", () => {
  const account = (fields: object) => ({ data: { user: { emailVerified: true, isAdmin: false, authorStatus: "none", ...fields } }, error: null });
  const areas = [
    { middleware: admin, address: "/admin/reports", next: "/admin/audit", allowed: { isAdmin: true }, other: { authorStatus: "active" } },
    { middleware: author, address: "/author/stats", next: "/author", allowed: { authorStatus: "active" }, other: { isAdmin: true } },
  ];

  it.each(areas)("$address shows a learner, and the other area's account, the 403 error page", async ({ middleware, address, other }) => {
    // The hint of the account that signed out must not matter.
    writeSignedInHint(true);
    for (const fields of [{}, other]) {
      abort.mockClear();
      answer(account(fields));
      await run({ middleware, address });
      expect(abort).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: 403, fatal: true }));
    }
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each(areas)("$address sends a visitor to sign in, then back, even with a stale hint", async ({ middleware, address }) => {
    writeSignedInHint(true);
    answer(visitor);
    await run({ middleware, address });
    expect(navigate).toHaveBeenCalledWith({ path: "/sign-in", query: { returnTo: address } }, { replace: true });
    expect(abort).not.toHaveBeenCalled();
  });

  it.each(areas)("$address opens for its account, asks once inside, and again after leaving", async ({ middleware, address, next, allowed }) => {
    answer(account(allowed));
    await run({ middleware, address });
    await run({ middleware, address: next, from: address });
    expect(getSession).toHaveBeenCalledOnce();
    answer(account({}));
    await run({ middleware, address, from: "/" });
    expect(abort).toHaveBeenCalledOnce();
  });

  it("opens the page when the check gets no answer", async () => {
    answer(noAnswer);
    await run({ middleware: admin, address: "/admin" });
    expect(abort).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("guest", () => {
  it("sends a signed-in user to returnTo", async () => {
    answer(learner);
    await run({ middleware: guest, address: "/sign-in?returnTo=/settings" });
    expect(navigate).toHaveBeenCalledWith("/settings", { external: false, replace: true });
  });

  it("loads a page with its own CSP fully", async () => {
    answer(learner);
    await run({ middleware: guest, address: "/sign-in?returnTo=/learn/a/b" });
    expect(navigate).toHaveBeenCalledWith("/learn/a/b", { external: true, replace: true });
  });

  it("opens /verify-email for a visitor, who can ask for a new link there", async () => {
    answer(visitor);
    await run({ middleware: guest, address: "/verify-email" });
    expect(navigate).not.toHaveBeenCalled();
  });

  it("trusts the server over a stale hint, so there is no redirect loop", async () => {
    writeSignedInHint(true);
    answer(visitor);
    await run({ middleware: guest, address: "/sign-in?returnTo=/settings" });
    expect(navigate).not.toHaveBeenCalled();
    expect(readSignedInHint()).toBe(false);
  });

  it("opens the page when the check gets no answer", async () => {
    answer(noAnswer);
    await run({ middleware: guest, address: "/sign-in" });
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("pages", () => {
  const middlewareOf = (path: string) => useRouter().resolve(path).matched.at(-1)?.meta.middleware;

  it("guards every page that needs an account, and leaves the public ones open", () => {
    // Two addresses have no page of their own, only a redirect to a guarded one: /author/reports (M27) and the one in the
    // admin's email, /admin/applications.
    const redirects = new Set(["/author/reports", "/admin/applications"]);
    const guarded = useRouter().getRoutes().filter((route) => /^\/(author|admin)\b/.test(route.path) && !redirects.has(route.path));
    expect(guarded.length).toBeGreaterThanOrEqual(13);
    for (const route of guarded) expect(route.meta.middleware, route.path).toBe(route.path.split("/")[1]);
    for (const path of ["/settings", "/my-learning", "/learn/a/exam", "/become-an-author", "/approve"]) expect(middlewareOf(path), path).toBe("signed-in");
    for (const path of ["/sign-in", "/sign-up", "/reset-password", "/verify-email"]) expect(middlewareOf(path), path).toBe("guest");
    for (const path of ["/", "/courses", "/leaderboard", "/learn/a/b"]) expect(middlewareOf(path), path).toBeUndefined();
  });
});
