import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import SignUpPage from "~/features/auth/components/SignUpPage.vue";
import VerifyEmailPage from "~/features/auth/components/VerifyEmailPage.vue";
import { useSignedIn } from "~/features/auth/composables/useSignedIn";

// A new account from the visitor's side (decisions 0091 and 0092): sign-up asks for the email only, "Check your email" with
// "Send a new link", and the emailed link's page, where the password is chosen.

const client = vi.hoisted(() => ({ signUp: vi.fn(), send: vi.fn(), save: vi.fn(), session: vi.fn() }));
vi.mock("~/features/auth/utils/auth-client", () => ({
  authClient: {
    $fetch: client.signUp,
    resetPassword: client.save,
    signIn: { social: vi.fn() },
    sendVerificationEmail: client.send,
    getSession: client.session,
  },
}));
vi.mock("#shared/utils/ad-pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("#shared/utils/ad-pages")>()), needsFullLoad: () => false }));
const turnstile = { token: ref<string | null>(null), failed: ref(false), reset: vi.fn() };
vi.mock("~/features/auth/composables/useTurnstile", () => ({ useTurnstile: () => turnstile }));

const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);

enableAutoUnmount(afterEach);

const EMAIL = "dara@example.com";
const LINK = { email: EMAIL, callbackURL: "/settings", fetchOptions: { headers: { "x-captcha-response": "token" } } };

beforeEach(() => {
  vi.clearAllMocks();
  client.session.mockResolvedValue({ data: null, error: null });
  turnstile.token.value = "token";
  client.send.mockResolvedValue({ error: null });
});

async function submit(wrapper: VueWrapper) {
  await wrapper.get("input[type=email]").setValue(EMAIL);
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

const button = (wrapper: VueWrapper, text: string) => wrapper.findAll("button").find((item) => item.text() === text);

describe("after a sign-up", () => {
  async function signedUp() {
    client.signUp.mockResolvedValue({ error: null });
    const wrapper = await mountSuspended(SignUpPage, { route: "/sign-up?returnTo=/settings" });
    await submit(wrapper);
    return wrapper;
  }

  it("stays on the page and says to check the email, with the address", async () => {
    const wrapper = await signedUp();
    expect(client.signUp).toHaveBeenCalledExactlyOnceWith("/sign-up/email", {
      method: "POST",
      body: { email: EMAIL, name: "Learner", callbackURL: "/settings" },
      headers: { "x-captcha-response": "token" },
    });
    expect(wrapper.get("h1").text()).toBe("Check your email");
    expect(wrapper.text()).toContain(EMAIL);
    expect(wrapper.find("form").exists()).toBe(false);
    expect(useRoute().path).toBe("/sign-up");
  });

  it("sends a new link once the check is done", async () => {
    const wrapper = await signedUp();
    turnstile.token.value = null;
    await button(wrapper, "Send a new link")!.trigger("click");
    expect(client.send).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Please complete the check above.");
    turnstile.token.value = "token";
    await button(wrapper, "Send a new link")!.trigger("click");
    await flushPromises();
    expect(client.send).toHaveBeenCalledExactlyOnceWith(LINK);
    expect(button(wrapper, "Email sent")!.attributes("disabled")).toBeDefined();
  });

  it("goes back to the form for another address, which asks for no password", async () => {
    const wrapper = await signedUp();
    await button(wrapper, "Use another email")!.trigger("click");
    expect(wrapper.find("input[type=email]").exists()).toBe(true);
    expect(wrapper.find("input[type=password]").exists()).toBe(false);
  });
});

describe("/verify-email", () => {
  it.each([["/verify-email?returnTo=/settings", "Verify your email"], ["/verify-email?returnTo=/settings&error=INVALID_TOKEN", "This link didn't work"]])("%s asks for the address and answers sent", async (route, title) => {
    const wrapper = await mountSuspended(VerifyEmailPage, { route });
    expect(wrapper.get("h1").text()).toBe(title);
    await submit(wrapper);
    expect(client.send).toHaveBeenCalledExactlyOnceWith(LINK);
    expect(wrapper.get("[data-testid=verify-link-sent]").text()).toContain("If that email has an account to verify");
  });

  it("offers to sign up again once a link was asked for, with the way back kept", async () => {
    const wrapper = await mountSuspended(VerifyEmailPage, { route: "/verify-email?returnTo=/settings" });
    expect(wrapper.find("[data-testid=sign-up-again]").exists()).toBe(false);
    await submit(wrapper);
    const link = wrapper.get("[data-testid=sign-up-again]");
    expect(link.text()).toBe("Sign up again");
    expect(link.attributes("href")).toBe("/sign-up?returnTo=%2Fsettings");
  });

  const LINK_PAGE = "/verify-email?returnTo=/settings&token=choose-1";

  async function saved(options: { error: object | null; route?: string }) {
    const { error, route = LINK_PAGE } = options;
    client.save.mockResolvedValue({ error });
    const wrapper = await mountSuspended(VerifyEmailPage, { route });
    expect(wrapper.get("h1").text()).toBe("Choose your password");
    expect(client.save).not.toHaveBeenCalled();
    await wrapper.get("input[type=password]").setValue("password long enough");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    return wrapper;
  }

  it("a good link asks for a password, and saving it goes back to where they were, signed in", async () => {
    await saved({ error: null });
    expect(client.save).toHaveBeenCalledExactlyOnceWith({ newPassword: "password long enough", token: "choose-1" });
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/settings", { external: false });
    expect(useSignedIn().value).toBe(true);
  });

  it("a new account goes home, not to an area it can't open", async () => {
    await saved({ error: null, route: "/verify-email?returnTo=/admin/users&token=choose-1" });
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/", { external: false });
  });

  it("loads the next page fully when another account was signed in here", async () => {
    client.session.mockResolvedValue({ data: { user: { id: "admin", isAdmin: true } }, error: null });
    await saved({ error: null });
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/settings", { external: true });
  });

  it.each(["INVALID_TOKEN", "USER_NOT_FOUND"])("a link that died since it was opened (%s) offers a new one", async (code) => {
    const wrapper = await saved({ error: { code, status: 400 } });
    expect(navigate).not.toHaveBeenCalled();
    expect(wrapper.get("h1").text()).toBe("This link didn't work");
    await submit(wrapper);
    expect(client.send).toHaveBeenCalledExactlyOnceWith(LINK);
  });

  it("any other refusal stays on the form with its reason", async () => {
    const wrapper = await saved({ error: { code: "ACCOUNT_SUSPENDED", status: 403 } });
    expect(navigate).not.toHaveBeenCalled();
    expect(wrapper.get("h1").text()).toBe("Choose your password");
    expect(wrapper.text()).toContain("This account is suspended.");
  });
});
