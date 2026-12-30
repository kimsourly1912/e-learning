import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { ACCOUNT_SUSPENDED } from "#shared/auth";
import SignInPage from "~/features/auth/components/SignInPage.vue";

// M28: a suspended account is told so, after the email form and after Google.

const signIn = vi.hoisted(() => ({ email: vi.fn(), social: vi.fn() }));
vi.mock("~/features/auth/utils/auth-client", () => ({ authClient: { signIn } }));

// Mounting moves the test app from "/" to the sign-in page, which the ad-boundary plugin turns into a page load.
vi.mock("#shared/utils/ad-pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("#shared/utils/ad-pages")>()), needsFullLoad: () => false }));
const turnstile = { token: ref<string | null>(null), failed: ref(false), reset: vi.fn() };
vi.mock("~/features/auth/composables/useTurnstile", () => ({ useTurnstile: () => turnstile }));

beforeEach(() => {
  vi.clearAllMocks();
  turnstile.token.value = "token";
});

async function submitted() {
  const wrapper = await mountSuspended(SignInPage, { route: "/sign-in" });
  await wrapper.get("input[type=email]").setValue("dara@example.com");
  await wrapper.get("input[type=password]").setValue("password long enough");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  return wrapper;
}

describe("the Turnstile check on password sign-in", () => {
  it("sends the token with the form, then asks for a new one", async () => {
    signIn.email.mockResolvedValue({ error: { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 } });
    await submitted();
    expect(signIn.email).toHaveBeenCalledExactlyOnceWith({
      email: "dara@example.com",
      password: "password long enough",
      fetchOptions: { headers: { "x-captcha-response": "token" } },
    });
    expect(turnstile.reset).toHaveBeenCalledOnce();
  });

  it("asks to complete the check first; Google sign-in needs none", async () => {
    turnstile.token.value = null;
    signIn.social.mockResolvedValue({ error: null });
    const wrapper = await submitted();
    expect(signIn.email).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Please complete the check above.");
    await wrapper.findAll("button").find((button) => button.text().includes("Google"))!.trigger("click");
    expect(signIn.social).toHaveBeenCalledOnce();
  });
});

describe("sign-in for a suspended account", () => {
  it("says so after the email form", async () => {
    signIn.email.mockResolvedValue({ error: { code: ACCOUNT_SUSPENDED, status: 403 } });
    const wrapper = await submitted();
    expect(wrapper.text()).toContain("This account is suspended.");
  });

  it("says so when Google sends the error back", async () => {
    const wrapper = await mountSuspended(SignInPage, { route: `/sign-in?error=${ACCOUNT_SUSPENDED}` });
    expect(wrapper.text()).toContain("This account is suspended.");
  });
});
