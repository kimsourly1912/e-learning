import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ACCOUNT_SUSPENDED } from "#shared/auth";
import SignInPage from "~/features/auth/components/SignInPage.vue";

// M28: a suspended account is told so, after the email form and after Google.

const signIn = vi.hoisted(() => ({ email: vi.fn(), social: vi.fn() }));
vi.mock("~/features/auth/utils/auth-client", () => ({ authClient: { signIn } }));

describe("sign-in for a suspended account", () => {
  it("says so after the email form", async () => {
    signIn.email.mockResolvedValue({ error: { code: ACCOUNT_SUSPENDED, status: 403 } });
    const wrapper = await mountSuspended(SignInPage, { route: "/sign-in" });
    await wrapper.get("input[type=email]").setValue("dara@example.com");
    await wrapper.get("input[type=password]").setValue("password long enough");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.text()).toContain("This account is suspended.");
  });

  it("says so when Google sends the error back", async () => {
    const wrapper = await mountSuspended(SignInPage, { route: `/sign-in?error=${ACCOUNT_SUSPENDED}` });
    expect(wrapper.text()).toContain("This account is suspended.");
  });
});
