import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiKeyView } from "#shared/contracts/api-key";
import { setSignedIn } from "~/features/auth";
import ApiKeysPage from "~/pages/author/api-keys.vue";

// The API keys page: the empty state with its link, the list, and revoke with a confirm that names the key.

const rpc = vi.hoisted(() => ({ apiKey: { list: vi.fn(), revoke: vi.fn(), create: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));

const DAY = 86_400_000;
function key(overrides: Partial<ApiKeyView>): ApiKeyView {
  return { id: "k1", name: "Claude Code", start: "el_ab12cd", scopes: ["course:import"], createdAt: Date.now() - DAY, expiresAt: Date.now() + 29 * DAY, lastUsedAt: null, ...overrides };
}

beforeEach(() => {
  vi.resetAllMocks();
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
});

async function openPage() {
  const wrapper = await mountSuspended(ApiKeysPage, { route: "/author/api-keys" });
  await flushPromises();
  return wrapper;
}

describe("API keys page", () => {
  it("says what keys are for and links to the course file format when there are none", async () => {
    rpc.apiKey.list.mockResolvedValue([]);
    const wrapper = await openPage();
    expect(wrapper.get("[data-testid=api-keys-empty]").text()).toContain("AI agent");
    expect(wrapper.get("[data-testid=api-keys-format-link]").attributes("href")).toBe("/course-format");
    expect(wrapper.find("[data-testid=api-key-list]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=api-key-open]").exists()).toBe(true);
  });

  it("always shows the link to the guide: empty, with keys and after a failed load", async () => {
    rpc.apiKey.list.mockResolvedValueOnce([]);
    expect((await openPage()).get("[data-testid=api-keys-guide-link]").attributes("href")).toBe("/course-format#use-an-api-key");
    rpc.apiKey.list.mockResolvedValueOnce([key({})]);
    expect((await openPage()).get("[data-testid=api-keys-guide-link]").attributes("href")).toBe("/course-format#use-an-api-key");
    rpc.apiKey.list.mockRejectedValueOnce(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    const failed = await openPage();
    expect(failed.find("[data-testid=api-keys-load-error]").exists()).toBe(true);
    expect(failed.find("[data-testid=api-keys-guide-link]").exists()).toBe(true);
  });

  it("lists the keys, and labels an expired one that is still listed", async () => {
    rpc.apiKey.list.mockResolvedValue([key({ id: "a", name: "Fresh" }), key({ id: "b", name: "Stale", expiresAt: Date.now() - DAY })]);
    const wrapper = await openPage();
    const rows = wrapper.findAll("[data-testid=api-key-row]");
    expect(rows.map((row) => row.get("[data-testid=api-key-name]").text())).toEqual(["Fresh", "Stale"]);
    expect(rows[0]!.find("[data-testid=api-key-expired]").exists()).toBe(false);
    expect(rows[1]!.find("[data-testid=api-key-expired]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=api-keys-empty]").exists()).toBe(false);
  });

  it("asks first, naming the key, and revokes nothing when the author says no", async () => {
    rpc.apiKey.list.mockResolvedValue([key({ name: "Claude Code" })]);
    confirm.mockResolvedValue(false);
    const wrapper = await openPage();
    await wrapper.get("[data-testid=api-key-revoke]").trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Revoke "Claude Code"?', confirmLabel: "Revoke key" }));
    expect(rpc.apiKey.revoke).not.toHaveBeenCalled();
  });

  it("revokes the key after a yes, then reloads the list from the server", async () => {
    rpc.apiKey.list.mockResolvedValueOnce([key({ id: "k1" })]).mockResolvedValueOnce([]);
    rpc.apiKey.revoke.mockResolvedValue(undefined);
    confirm.mockResolvedValue(true);
    const wrapper = await openPage();
    await wrapper.get("[data-testid=api-key-revoke]").trigger("click");
    await flushPromises();
    expect(rpc.apiKey.revoke).toHaveBeenCalledWith({ id: "k1" });
    expect(rpc.apiKey.list).toHaveBeenCalledTimes(2);
    expect(wrapper.find("[data-testid=api-key-row]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=api-keys-empty]").exists()).toBe(true);
  });

  it("reloads the list when the key was already gone", async () => {
    rpc.apiKey.list.mockResolvedValueOnce([key({ id: "k1" })]).mockResolvedValueOnce([]);
    rpc.apiKey.revoke.mockRejectedValue(new ORPCError("API_KEY_NOT_FOUND", { status: 404 }));
    confirm.mockResolvedValue(true);
    const wrapper = await openPage();
    await wrapper.get("[data-testid=api-key-revoke]").trigger("click");
    await flushPromises();
    expect(rpc.apiKey.list).toHaveBeenCalledTimes(2);
    expect(wrapper.find("[data-testid=api-key-row]").exists()).toBe(false);
  });

  it("shows a retry when the list can't be loaded", async () => {
    rpc.apiKey.list.mockRejectedValue(new TypeError("Failed to fetch"));
    const wrapper = await openPage();
    expect(wrapper.find("[data-testid=api-keys-load-error]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=api-key-open]").exists()).toBe(false);
    rpc.apiKey.list.mockResolvedValue([]);
    await wrapper.get("[data-testid=api-keys-retry]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=api-keys-empty]").exists()).toBe(true);
  });

  it("reloads the list when the create dialog closes after a create that got no answer", async () => {
    rpc.apiKey.list.mockResolvedValueOnce([]).mockResolvedValueOnce([key({ id: "made", name: "Never shown" })]);
    rpc.apiKey.create.mockRejectedValue(new TypeError("Failed to fetch"));
    const wrapper = await openPage();
    await wrapper.get("[data-testid=api-key-open]").trigger("click");
    await flushPromises();
    const field = document.body.querySelector<HTMLInputElement>("[data-testid=api-key-name-input]")!;
    field.value = "Claude Code";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await flushPromises();
    document.body.querySelector<HTMLButtonElement>("[data-testid=api-key-create]")!.click();
    await flushPromises();
    expect(document.body.querySelector("[data-testid=api-key-create-error]")).not.toBeNull();
    expect(rpc.apiKey.list).toHaveBeenCalledTimes(1);
    document.body.querySelector<HTMLButtonElement>("[data-testid=api-key-cancel]")!.click();
    await flushPromises();
    expect(rpc.apiKey.list).toHaveBeenCalledTimes(2);
    expect(wrapper.get("[data-testid=api-key-name]").text()).toBe("Never shown");
    wrapper.unmount();
  });
});
