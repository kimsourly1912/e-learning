import { mockNuxtImport } from "@nuxt/test-utils/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import guest from "~/middleware/guest";
import signedIn from "~/middleware/signed-in";
import { readSignedInHint, writeSignedInHint } from "~/features/auth";

const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);

const getSession = vi.hoisted(() => vi.fn());
vi.mock("~/features/auth/utils/auth-client", () => ({ authClient: { getSession } }));
const answer = (value: unknown) => getSession.mockResolvedValue(value);
const visitor = { data: null, error: null };
const learner = { data: { user: { emailVerified: true } }, error: null };
const noAnswer = { data: null, error: { status: 500 } };

interface RunOptions {
  middleware: typeof guest;
  address: string;
}

async function run(options: RunOptions) {
  const { middleware, address } = options;
  const to = useRouter().resolve(address);
  await middleware(to as never, to as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  useState("auth:signed-in").value = false;
  useState("auth:signed-in-known").value = false;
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

  it("loads the sign-in page fully for a visitor who opens /verify-email", async () => {
    answer(visitor);
    await run({ middleware: guest, address: "/verify-email" });
    expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/sign-in\?/), { external: true, replace: true });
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
    for (const route of guarded) expect(route.meta.middleware, route.path).toBe("signed-in");
    for (const path of ["/admin", "/admin/authors", "/settings", "/my-learning", "/learn/a/exam", "/become-an-author", "/approve"]) expect(middlewareOf(path), path).toBe("signed-in");
    for (const path of ["/sign-in", "/sign-up", "/reset-password", "/verify-email"]) expect(middlewareOf(path), path).toBe("guest");
    for (const path of ["/", "/courses", "/leaderboard", "/learn/a/b"]) expect(middlewareOf(path), path).toBeUndefined();
  });
});
