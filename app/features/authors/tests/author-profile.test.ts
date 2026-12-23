import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AuthorProfileForm from "~/features/authors/components/AuthorProfileForm.vue";

const rpc = vi.hoisted(() => ({ authorProfile: { get: vi.fn(), update: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

beforeEach(() => {
  vi.resetAllMocks();
  rpc.authorProfile.get.mockResolvedValue({ publicName: "Dara Sok", bio: "", version: 1, nextPublicNameChangeAt: null });
});

async function open() {
  const wrapper = await mountSuspended(AuthorProfileForm);
  await flushPromises();
  return wrapper;
}

const name = (wrapper: Awaited<ReturnType<typeof open>>) => wrapper.get("input").element as HTMLInputElement;

async function save(wrapper: Awaited<ReturnType<typeof open>>) {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

describe("AuthorProfileForm", () => {
  it("saves with the version it loaded, and the next save uses the new one", async () => {
    rpc.authorProfile.update.mockImplementation(async (input) => ({ publicName: input.publicName, bio: input.bio, version: input.expectedVersion + 1 }));
    const wrapper = await open();
    await wrapper.get("input").setValue("New Name");
    await save(wrapper);
    expect(rpc.authorProfile.update).toHaveBeenLastCalledWith({ expectedVersion: 1, publicName: "New Name", bio: "" });
    await wrapper.get("textarea").setValue("I teach SQL.");
    await save(wrapper);
    expect(rpc.authorProfile.update).toHaveBeenLastCalledWith({ expectedVersion: 2, publicName: "New Name", bio: "I teach SQL." });
  });

  it("on a 409 keeps what was typed until the author loads the latest version", async () => {
    rpc.authorProfile.update.mockRejectedValue(new ORPCError("VERSION_CONFLICT", { status: 409 }));
    const wrapper = await open();
    rpc.authorProfile.get.mockResolvedValue({ publicName: "Other Tab", bio: "Theirs", version: 2 });
    await wrapper.get("input").setValue("My Name");
    await save(wrapper);
    expect(wrapper.find("[data-testid=version-conflict]").exists()).toBe(true);
    expect(name(wrapper).value).toBe("My Name");
    expect(wrapper.get("button[type=submit]").attributes("disabled")).toBeDefined();
    await wrapper.get("[data-testid=profile-load-latest]").trigger("click");
    await flushPromises();
    expect(name(wrapper).value).toBe("Other Tab");
    expect(wrapper.find("[data-testid=version-conflict]").exists()).toBe(false);
  });

  it("shows a refused name in place", async () => {
    rpc.authorProfile.update.mockRejectedValue(new ORPCError("PUBLIC_NAME_NOT_ALLOWED", { status: 400 }));
    const wrapper = await open();
    await wrapper.get("input").setValue("Bad Name");
    await save(wrapper);
    expect(wrapper.get("[data-testid=profile-notice]").text()).toContain("isn't allowed");
  });

  it("says it is for authors when the server answers 403", async () => {
    rpc.authorProfile.get.mockRejectedValue(new ORPCError("FORBIDDEN", { status: 403 }));
    const wrapper = await open();
    expect(wrapper.text()).toContain("This area is for authors only.");
    expect(wrapper.find("form").exists()).toBe(false);
  });

  const locked = Date.UTC(2027, 0, 20);

  it("closes the name field with the date while a change must wait, and still saves the bio", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 23));
    rpc.authorProfile.get.mockResolvedValue({ publicName: "Dara Sok", bio: "", version: 1, nextPublicNameChangeAt: locked });
    rpc.authorProfile.update.mockImplementation(async (input) => ({ publicName: input.publicName, bio: input.bio, version: 2, nextPublicNameChangeAt: locked }));
    const wrapper = await open();
    expect(name(wrapper).disabled).toBe(true);
    expect(wrapper.text()).toContain("You can change your name again on 20 January 2027.");
    expect(wrapper.text()).toContain("at most once every 30 days");
    await wrapper.get("textarea").setValue("I teach SQL.");
    await save(wrapper);
    expect(rpc.authorProfile.update).toHaveBeenCalledWith({ expectedVersion: 1, publicName: "Dara Sok", bio: "I teach SQL." });
    vi.useRealTimers();
  });

  it("on PUBLIC_NAME_CHANGE_TOO_SOON says the date and puts the saved name back", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 23));
    rpc.authorProfile.update.mockRejectedValue(new ORPCError("PUBLIC_NAME_CHANGE_TOO_SOON", { status: 409, data: { nextPublicNameChangeAt: locked } }));
    const wrapper = await open();
    await wrapper.get("input").setValue("Another Name");
    await save(wrapper);
    expect(wrapper.get("[data-testid=profile-notice]").text()).toContain("You can change your name again on 20 January 2027.");
    expect(name(wrapper).value).toBe("Dara Sok");
    expect(name(wrapper).disabled).toBe(true);
    vi.useRealTimers();
  });

  it.each([
    ["PUBLIC_NAME_RESERVED", "This name uses a word kept for the site."],
    ["PUBLIC_NAME_TAKEN", "Another author already uses this name, or one that looks the same."],
  ])("explains %s", async (code, message) => {
    rpc.authorProfile.update.mockRejectedValue(new ORPCError(code, { status: 409 }));
    const wrapper = await open();
    await wrapper.get("input").setValue("Another Name");
    await save(wrapper);
    expect(wrapper.get("[data-testid=profile-notice]").text()).toContain(message);
  });
});
