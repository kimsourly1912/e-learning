import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ref } from "vue";
import SignInPage from "~/features/auth/components/SignInPage.vue";
import { applySignedIn, readAccountHints, readSignedInHint, writeAccountHints } from "~/features/auth";

// The real client, on a fake `fetch`.
vi.unmock("~/features/auth/utils/auth-client");
const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);
// Mounting moves the test app from "/" to the sign-in page, which the ad-boundary plugin turns into a page load.
vi.mock("#shared/utils/ad-pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("#shared/utils/ad-pages")>()), needsFullLoad: () => false }));
vi.mock("~/features/auth/composables/useTurnstile", () => ({
  useTurnstile: () => ({ token: ref("token"), failed: ref(false), reset: vi.fn() }),
}));
const fetchMock = vi.fn<typeof fetch>();

const learner = { id: "u1", email: "dara@example.com", emailVerified: true, isAdmin: false, authorStatus: "none" };

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  applySignedIn(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function submit(route: string) {
  const wrapper = await mountSuspended(SignInPage, { route });
  await wrapper.get("input[type=email]").setValue("dara@example.com");
  await wrapper.get("input[type=password]").setValue("password long enough");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  return wrapper;
}

/** A small server: whoever is signed in now, and the learner after the form is sent. */
function serve(options: { before: object | null }) {
  let user = options.before;
  fetchMock.mockImplementation(async (input) => {
    if (String(input instanceof Request ? input.url : input).includes("/sign-in/email")) user = learner;
    return Response.json(user && { user, token: "t", session: { id: "s1" } });
  });
}

it("says that the server wasn't reached, and lets the person try again", async () => {
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
  const wrapper = await submit("/sign-in");
  await vi.waitFor(() => expect(wrapper.text()).toContain("We couldn't reach the server."));
  expect(wrapper.get("button[type=submit]").attributes("disabled")).toBeUndefined();
  expect(navigate).not.toHaveBeenCalled();
});

it("sends a learner home, not to the admin page the previous account left in the address", async () => {
  serve({ before: null });
  await submit("/sign-in?returnTo=/admin/reports");
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { external: false }));
});

it("signing in again drops the first account's hints and loads the next page fully", async () => {
  serve({ before: { ...learner, id: "admin", isAdmin: true } });
  applySignedIn(true);
  writeAccountHints({ isAdmin: true, isAuthor: true, canApply: false });
  await submit("/sign-in?reauth=1&returnTo=/settings");
  await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/settings", { external: true }));
  expect(readAccountHints()).toEqual({ isAdmin: false, isAuthor: false, canApply: false });
  expect(readSignedInHint()).toBe(true);
});
