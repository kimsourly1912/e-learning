import { mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import SignInPage from "~/features/auth/components/SignInPage.vue";
import SignUpPage from "~/features/auth/components/SignUpPage.vue";
import VerifyEmailPage from "~/features/auth/components/VerifyEmailPage.vue";

// Verify before sign-in (decision 0091): "Check your email" after a sign-up, and "Send a new link" on the three pages.

const client = vi.hoisted(() => ({ signUp: vi.fn(), signIn: vi.fn(), send: vi.fn(), session: { value: { data: null as object | null, isPending: false } } }));
vi.mock("~/features/auth/utils/auth-client", () => ({
  authClient: {
    signUp: { email: client.signUp },
    signIn: { email: client.signIn, social: vi.fn() },
    sendVerificationEmail: client.send,
    getSession: async () => ({ data: null, error: null }),
    useSession: () => ref(client.session.value),
  },
}));
vi.mock("#shared/utils/ad-pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("#shared/utils/ad-pages")>()), needsFullLoad: () => false }));
const turnstile = { token: ref<string | null>(null), failed: ref(false), reset: vi.fn() };
vi.mock("~/features/auth/composables/useTurnstile", () => ({ useTurnstile: () => turnstile }));

enableAutoUnmount(afterEach);

const EMAIL = "dara@example.com";
const LINK = { email: EMAIL, callbackURL: "/verify-email?verified=1&returnTo=%2Fsettings", fetchOptions: { headers: { "x-captcha-response": "token" } } };

beforeEach(() => {
  vi.clearAllMocks();
  turnstile.token.value = "token";
  client.session.value = { data: null, isPending: false };
  client.send.mockResolvedValue({ error: null });
});

async function submit(wrapper: VueWrapper) {
  await wrapper.get("input[type=email]").setValue(EMAIL);
  const password = wrapper.find("input[type=password]");
  if (password.exists()) await password.setValue("password long enough");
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
    expect(client.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: EMAIL, callbackURL: LINK.callbackURL }));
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

  it("goes back to the form for another address, without the password", async () => {
    const wrapper = await signedUp();
    await button(wrapper, "Use another email")!.trigger("click");
    expect((wrapper.get("input[type=password]").element as HTMLInputElement).value).toBe("");
  });
});

describe("sign-in", () => {
  it("offers a new link for an unverified account", async () => {
    client.signIn.mockResolvedValue({ error: { code: "EMAIL_NOT_VERIFIED", status: 403 } });
    const wrapper = await mountSuspended(SignInPage, { route: "/sign-in?returnTo=/settings" });
    await submit(wrapper);
    expect(wrapper.text()).toContain("Your email isn't verified yet.");
    await wrapper.get("[data-testid=send-verify-link]").trigger("click");
    await flushPromises();
    expect(client.send).toHaveBeenCalledExactlyOnceWith(LINK);
  });

  it("says only that they don't match for a wrong password", async () => {
    client.signIn.mockResolvedValue({ error: { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 } });
    const wrapper = await mountSuspended(SignInPage, { route: "/sign-in" });
    await submit(wrapper);
    expect(wrapper.text()).toContain("That email and password don't match.");
    expect(wrapper.find("[data-testid=send-verify-link]").exists()).toBe(false);
  });
});

describe("/verify-email", () => {
  it.each([["/verify-email?returnTo=/settings", "Verify your email"], ["/verify-email?verified=1&returnTo=/settings&error=TOKEN_EXPIRED", "This link didn't work"]])("%s asks for the address and answers sent", async (route, title) => {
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

  it("a good link shows Continue to where they were; a used one, with no session, asks to sign in", async () => {
    client.session.value = { data: { user: {} }, isPending: false };
    const signedIn = await mountSuspended(VerifyEmailPage, { route: "/verify-email?verified=1&returnTo=/settings" });
    expect(signedIn.get("a").text()).toBe("Continue");
    expect(signedIn.get("a").attributes("href")).toBe("/settings");
    client.session.value = { data: null, isPending: false };
    const visitor = await mountSuspended(VerifyEmailPage, { route: "/verify-email?verified=1&returnTo=/settings" });
    expect(visitor.get("a").text()).toBe("Sign in");
    expect(visitor.get("a").attributes("href")).toContain("/sign-in?returnTo=");
  });
});
