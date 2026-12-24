import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AccountMenu from "~/components/AccountMenu.vue";
import { useSignedIn } from "~/features/auth";
import SettingsPage from "~/features/profiles/components/SettingsPage.vue";
import { provideAuthorLeaveGuard, useAuthorDraft } from "~/utils/author-leave";

// The one sign out (app/features/auth): the view changes only when the server said yes, and unsaved edits in the author
// area ask first.

const auth = vi.hoisted(() => ({ signOut: vi.fn() }));
vi.mock("~/features/auth/utils/auth-client", () => ({
  authClient: { signOut: auth.signOut, useSession: () => ref({ data: { user: { email: "a@example.com", emailVerified: true } } }) },
}));
const rpc = vi.hoisted(() => ({ me: { summary: vi.fn() }, profile: { get: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));
const { navigate, toast } = vi.hoisted(() => ({ navigate: vi.fn(), toast: { add: vi.fn() } }));
mockNuxtImport("navigateTo", () => navigate);
mockNuxtImport("useToast", () => () => toast);

enableAutoUnmount(afterEach);

beforeEach(() => {
  vi.resetAllMocks();
  auth.signOut.mockResolvedValue({ error: null });
  rpc.profile.get.mockRejectedValue(new Error("not needed"));
  useState("me:summary").value = { status: "failed", summary: null, courses: {} };
  useSignedIn().value = true;
});

async function pressInMenu(wrapper: Awaited<ReturnType<typeof mountSuspended>>) {
  await wrapper.get("[data-testid=account-menu]").trigger("click");
  await flushPromises();
  const item = [...document.body.querySelectorAll<HTMLElement>("[role=menuitem]")].find((one) => one.textContent?.trim() === "Sign out")!;
  item.click();
  await flushPromises();
}

async function fromMenu() {
  const wrapper = await mountSuspended(AccountMenu, { attachTo: document.body });
  return () => pressInMenu(wrapper);
}

async function fromSettings() {
  const wrapper = await mountSuspended(SettingsPage);
  await flushPromises();
  const button = () => wrapper.findAll("button").find((one) => one.text() === "Sign out")!;
  return async () => {
    await button().trigger("click");
    await flushPromises();
  };
}

describe.each([["the avatar's menu", fromMenu], ["Settings", fromSettings]] as const)("sign out from %s", (_where, mount) => {
  it("calls the server once, changes the view and goes home", async () => {
    const press = await mount();
    await press();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(useSignedIn().value).toBe(false);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/");
    expect(toast.add).not.toHaveBeenCalled();
  });

  it.each([
    ["an error answer", () => auth.signOut.mockResolvedValue({ error: { status: 500 } })],
    ["no answer", () => auth.signOut.mockRejectedValue(new TypeError("offline"))],
  ])("stays signed in and says so after %s, and can be tried again", async (_case, fail) => {
    fail();
    const press = await mount();
    await press();
    expect(useSignedIn().value).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({
      title: "Couldn't sign out",
      description: "You're still signed in. Check your connection and try again.",
      color: "error",
    });
    await press();
    expect(auth.signOut).toHaveBeenCalledTimes(2);
  });

  it("does nothing on a second press while it runs", async () => {
    const answer = Promise.withResolvers<{ error: null }>();
    auth.signOut.mockReturnValue(answer.promise);
    const press = await mount();
    await press();
    await press();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    answer.resolve({ error: null });
    await flushPromises();
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});

describe("sign out in the author area with unsaved edits", () => {
  const Editor = defineComponent({
    setup() {
      useAuthorDraft(() => true);
      return () => null;
    },
  });
  const AuthorArea = defineComponent({
    setup() {
      provideAuthorLeaveGuard();
      return () => h("div", [h(Editor), h(AccountMenu, { area: "author" })]);
    },
  });

  /** Whether the browser would ask before leaving the page. */
  const browserWouldAsk = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  const openArea = () => mountSuspended(AuthorArea, { attachTo: document.body });

  it("asks first; Keep editing makes no call and keeps the author signed in", async () => {
    confirm.mockResolvedValue(false);
    const wrapper = await openArea();
    await pressInMenu(wrapper);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(useSignedIn().value).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    expect(browserWouldAsk()).toBe(true);
    // The menu handed focus back before the dialog opened.
    expect(document.activeElement).toBe(wrapper.get("[data-testid=account-menu]").element);
  });

  it("after Discard, signs out and goes home with no second question", async () => {
    confirm.mockResolvedValue(true);
    // What a move that loads a new document (ads on) would meet.
    let asked: boolean | undefined;
    navigate.mockImplementation(() => {
      asked = browserWouldAsk();
    });
    const wrapper = await openArea();
    await pressInMenu(wrapper);
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/");
    expect(asked).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("keeps protecting the edits when the sign-out fails after Discard", async () => {
    confirm.mockResolvedValue(true);
    auth.signOut.mockResolvedValue({ error: { status: 500 } });
    const wrapper = await openArea();
    await pressInMenu(wrapper);
    expect(useSignedIn().value).toBe(true);
    expect(browserWouldAsk()).toBe(true);
  });
});
