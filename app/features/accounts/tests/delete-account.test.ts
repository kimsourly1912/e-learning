import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DeleteAccount from "~/features/accounts/components/DeleteAccount.vue";
import { accountErrorMessage } from "~/features/accounts/utils/messages";

const rpc = vi.hoisted(() => ({ account: { delete: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);

beforeEach(() => {
  vi.resetAllMocks();
});

async function open() {
  const wrapper = await mountSuspended(DeleteAccount);
  const button = () => wrapper.get("[data-testid=delete-account-button]");
  const type = async (text: string) => {
    await wrapper.get("[data-testid=delete-confirm-input]").setValue(text);
  };
  return { wrapper, button, type };
}

describe("accountErrorMessage", () => {
  it("has its own message for each code the procedure can answer", () => {
    const codes = ["REAUTH_REQUIRED", "ADMIN_ACCOUNT", "AUTHOR_HAS_COURSES", "UNAUTHENTICATED", "RATE_LIMITED"];
    expect(new Set(codes.map(accountErrorMessage)).size).toBe(codes.length);
    expect(accountErrorMessage("REAUTH_REQUIRED")).toBe("Sign in again to delete your account.");
    expect(accountErrorMessage("SOMETHING_NEW")).toBe("We couldn't confirm the delete. Reload the page to check.");
    expect(accountErrorMessage("SOMETHING_NEW")).not.toContain("Nothing was deleted");
  });
});

describe("DeleteAccount", () => {
  it("warns about what goes, and reminds the learner to download certificate PDFs with a link to them", async () => {
    const { wrapper } = await open();
    const text = wrapper.text();
    expect(text).toContain("profile");
    expect(text).toContain("progress");
    expect(text).toContain("points");
    expect(text).toContain("leaderboard");
    expect(text).toContain("certificates");
    expect(text).toContain('"not found"');
    expect(wrapper.get("[data-testid=delete-pdf-reminder]").text()).toContain("Download your certificate PDFs first");
    expect(wrapper.get("[data-testid=delete-pdf-reminder] a").attributes("href")).toBe("/my-learning");
  });

  it("keeps the button off until DELETE is typed exactly, and sends nothing before that", async () => {
    const { button, type } = await open();
    expect(button().attributes("disabled")).toBeDefined();
    await type("delete");
    expect(button().attributes("disabled")).toBeDefined();
    await type("DELETE ");
    expect(button().attributes("disabled")).toBeDefined();
    await type("DELETE");
    expect(button().attributes("disabled")).toBeUndefined();
    expect(rpc.account.delete).not.toHaveBeenCalled();
  });

  it("deletes with no input, then loads the home page fully", async () => {
    rpc.account.delete.mockResolvedValue({ deleted: true });
    const { button, type } = await open();
    await type("DELETE");
    await button().trigger("click");
    await flushPromises();
    expect(rpc.account.delete).toHaveBeenCalledWith();
    expect(navigate).toHaveBeenCalledWith("/", { external: true });
  });

  it.each(["REAUTH_REQUIRED", "UNAUTHENTICATED"])("%s asks for a new sign-in that comes back to settings", async (code) => {
    rpc.account.delete.mockRejectedValue(new ORPCError(code, { status: code === "UNAUTHENTICATED" ? 401 : 403 }));
    const { wrapper, button, type } = await open();
    await type("DELETE");
    await button().trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=delete-error]").text()).toContain(accountErrorMessage(code));
    expect(wrapper.get("[data-testid=delete-sign-in-link]").attributes("href")).toBe("/sign-in?returnTo=/settings&reauth=1");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("explains ADMIN_ACCOUNT without a sign-in link, and lets the learner leave", async () => {
    rpc.account.delete.mockRejectedValue(new ORPCError("ADMIN_ACCOUNT", { status: 403 }));
    const { wrapper, button, type } = await open();
    await type("DELETE");
    await button().trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=delete-error]").text()).toContain("An admin account can't be deleted from the site.");
    expect(wrapper.find("[data-testid=delete-sign-in-link]").exists()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(button().attributes("disabled")).toBeUndefined();
  });
});
