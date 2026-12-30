import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VueDraggable } from "vue-draggable-plus";
import type { AdminCategoryItem } from "#shared/contracts/category";
import AdminCategoriesPage from "~/features/admin/components/AdminCategoriesPage.vue";
import { setSignedIn } from "~/features/auth";

const rpc = vi.hoisted(() => ({
  admin: { category: { list: vi.fn() } },
  category: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), reorder: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));

enableAutoUnmount(afterEach);

const art: AdminCategoryItem = { id: "a", name: "Art", slug: "art", sortOrder: 0, version: 3, courseCount: 2 };
const data: AdminCategoryItem = { id: "d", name: "Data", slug: "data", sortOrder: 4, version: 1, courseCount: 0 };
const conflict = () => new ORPCError("VERSION_CONFLICT", { status: 409 });

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  document.body.innerHTML = "";
  rpc.admin.category.list.mockResolvedValue([art, data]);
});

async function open() {
  const wrapper = await mountSuspended(AdminCategoriesPage, { route: "/admin/categories", attachTo: document.body });
  await flushPromises();
  return wrapper;
}
type Wrapper = Awaited<ReturnType<typeof open>>;
const names = (wrapper: Wrapper) => wrapper.findAll("[data-testid=category-card] h2").map((name) => name.text());
const inBody = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid=${testId}]`);
const inputs = () => [...document.body.querySelectorAll<HTMLInputElement>("[data-testid=category-form] input")];
async function type(options: { box: HTMLInputElement; text: string }) {
  options.box.value = options.text;
  options.box.dispatchEvent(new Event("input", { bubbles: true }));
  await flushPromises();
}
async function submit() {
  document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}
async function openMenu(options: { wrapper: Wrapper; name: string }) {
  await options.wrapper.get(`[aria-label='Actions for ${options.name}']`).trigger("click");
  await flushPromises();
  const item = (label: string) => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((node) => node.textContent?.trim().startsWith(label))!;
  return item;
}

describe("AdminCategoriesPage", () => {
  it("tells an account the server refuses so, with no list", async () => {
    rpc.admin.category.list.mockRejectedValue(new ORPCError("FORBIDDEN", { status: 403 }));
    const wrapper = await open();
    expect(wrapper.find("[data-testid=admin-only]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=category-add]").exists()).toBe(false);
  });

  it("shows each category with its courses, and a used one can't be deleted", async () => {
    const wrapper = await open();
    expect(wrapper.findAll("[data-testid=category-card]").map((card) => card.text())).toEqual(["Art2 courses", "Data0 courses"]);
    const item = await openMenu({ wrapper, name: "Art" });
    expect(item("Delete").hasAttribute("data-disabled")).toBe(true);
    expect(item("View in catalog").getAttribute("href")).toBe("/courses?category=art");
  });

  async function openSort(wrapper: Wrapper) {
    await wrapper.get("[data-testid=category-sort-open]").trigger("click");
    await flushPromises();
  }
  const sortRows = () => [...document.body.querySelectorAll("[data-testid=category-sort-row]")].map((row) => row.textContent?.trim());
  const save = () => inBody("category-sort-save") as HTMLButtonElement;
  const newOrder = { categories: [{ id: "d", expectedVersion: 1 }, { id: "a", expectedVersion: 3 }] };

  it("sorts in a dialog, by dragging, and saves once with every version", async () => {
    rpc.category.reorder.mockResolvedValue([{ ...data, version: 2 }, { ...art, version: 4 }]);
    const wrapper = await open();
    await openSort(wrapper);
    expect(save().disabled).toBe(true);
    wrapper.getComponent(VueDraggable).vm.$emit("update:modelValue", [data, art]);
    await flushPromises();
    expect(rpc.category.reorder).not.toHaveBeenCalled();
    save().click();
    await flushPromises();
    expect(rpc.category.reorder).toHaveBeenCalledExactlyOnceWith(newOrder);
    expect(names(wrapper)).toEqual(["Data", "Art"]);
    expect(inBody("category-sort")).toBeNull();
  });

  it("sorts with the arrow keys, and shows the latest list when it changed meanwhile", async () => {
    rpc.category.reorder.mockRejectedValue(conflict());
    const wrapper = await open();
    await openSort(wrapper);
    document.body.querySelector("[aria-label='Move Art']")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await flushPromises();
    expect(sortRows()).toEqual(["1Data", "2Art"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move Art");
    rpc.admin.category.list.mockResolvedValue([{ ...art, name: "Arts", version: 4 }, data]);
    save().click();
    await flushPromises();
    expect(rpc.category.reorder).toHaveBeenCalledWith(newOrder);
    expect(inBody("category-sort-conflict")).not.toBeNull();
    expect(sortRows()).toEqual(["1Arts", "2Data"]);
  });

  it("asks before it drops an unsaved order", async () => {
    const wrapper = await open();
    await openSort(wrapper);
    wrapper.getComponent(VueDraggable).vm.$emit("update:modelValue", [data, art]);
    await flushPromises();
    const cancel = async (discard: boolean) => {
      confirm.mockResolvedValueOnce(discard);
      [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Cancel")!.click();
      await flushPromises();
    };
    await cancel(false);
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Discard unsaved changes?" }));
    expect(sortRows()).toEqual(["1Data", "2Art"]);
    await cancel(true);
    expect(inBody("category-sort")).toBeNull();
    expect(names(wrapper)).toEqual(["Art", "Data"]);
    expect(rpc.category.reorder).not.toHaveBeenCalled();
  });

  it("offers no sorting for a single category", async () => {
    rpc.admin.category.list.mockResolvedValue([art]);
    expect((await open()).find("[data-testid=category-sort-open]").exists()).toBe(false);
  });

  it("adds one at the end, with an address made from the name", async () => {
    const wrapper = await open();
    await wrapper.get("[data-testid=category-add]").trigger("click");
    await flushPromises();
    expect(inputs()).toHaveLength(1);
    await type({ box: inputs()[0]!, text: "Web design" });
    expect(inBody("category-address")?.textContent).toContain("/courses?category=web-design");
    await submit();
    expect(rpc.category.create).toHaveBeenCalledWith({ name: "Web design", slug: "web-design", sortOrder: 5 });
    expect(inBody("category-form")).toBeNull();
  });

  it("asks for an address when the name gives none", async () => {
    const wrapper = await open();
    await wrapper.get("[data-testid=category-add]").trigger("click");
    await flushPromises();
    await type({ box: inputs()[0]!, text: "សិល្បៈ" });
    await submit();
    expect(rpc.category.create).not.toHaveBeenCalled();
    expect(inputs()).toHaveLength(2);
  });

  it("keeps what was typed after a 409, names the latest, and replaces it only on a second save", async () => {
    rpc.category.update.mockRejectedValueOnce(conflict());
    const wrapper = await open();
    (await openMenu({ wrapper, name: "Art" }))("Edit").click();
    await flushPromises();
    await type({ box: inputs()[0]!, text: "Fine art" });
    expect(inBody("category-address")?.textContent).toMatch(/category=art\s*$/);
    rpc.admin.category.list.mockResolvedValue([{ ...art, name: "Arts", version: 4, sortOrder: 1 }, data]);
    await submit();
    expect(inBody("category-stale")?.textContent).toContain("“Arts”");
    expect(inputs()[0]!.value).toBe("Fine art");
    await submit();
    expect(rpc.category.update).toHaveBeenLastCalledWith({ id: "a", expectedVersion: 4, sortOrder: 1, name: "Fine art", slug: "art" });
    expect(inBody("category-form")).toBeNull();
  });
});
