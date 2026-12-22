import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminApplicationView } from "#shared/contracts/admin";
import ApplicationList from "~/features/admin/components/ApplicationList.vue";
import ApplicationReview from "~/features/admin/components/ApplicationReview.vue";
import CategoryAdmin from "~/features/admin/components/CategoryAdmin.vue";

const rpc = vi.hoisted(() => ({
  admin: { application: { list: vi.fn(), get: vi.fn(), approve: vi.fn(), reject: vi.fn() }, author: { grant: vi.fn() } },
  category: { list: vi.fn() },
  me: { summary: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));

const forbidden = () => new ORPCError("FORBIDDEN", { status: 403 });

const request: AdminApplicationView = {
  id: "0190a1b2-0000-7000-8000-000000000001",
  status: "pending",
  publicName: "Dara <b>Sok</b>",
  createdAt: Date.UTC(2026, 11, 20),
  decidedAt: null,
  teaches: "SQL for beginners",
  sampleUrl: "https://example.com/video",
  decisionReason: null,
  version: 2,
  account: { createdAt: Date.now() - 3 * 24 * 60 * 60 * 1000, emailVerified: true, coursesFinished: 4 },
};

beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = "";
  rpc.admin.application.get.mockResolvedValue(request);
});

async function open() {
  const wrapper = await mountSuspended(ApplicationReview, { props: { id: request.id }, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

const rejectForm = () => document.body.querySelector<HTMLFormElement>("form")!;
async function typeReason(text: string) {
  const box = document.body.querySelector("textarea")!;
  box.value = text;
  box.dispatchEvent(new Event("input"));
  await flushPromises();
}
async function sendReason() {
  rejectForm().dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}

describe("ApplicationReview", () => {
  it("shows the answers and the account as text, and the link safely in a new tab", async () => {
    const wrapper = await open();
    expect(wrapper.text()).toContain("Dara <b>Sok</b>");
    expect(wrapper.find("b").exists()).toBe(false);
    expect(wrapper.get("[data-testid=account-age]").text()).toContain("3 days old");
    const link = wrapper.get("[data-testid=sample-link]");
    expect(link.attributes()).toMatchObject({ href: "https://example.com/video", target: "_blank", rel: "noopener noreferrer nofollow" });
  });

  it("never makes a link that isn't https clickable", async () => {
    rpc.admin.application.get.mockResolvedValue({ ...request, sampleUrl: "javascript:alert(1)" });
    const wrapper = await open();
    expect(wrapper.find("[data-testid=sample-link]").exists()).toBe(false);
    expect(wrapper.text()).toContain("javascript:alert(1)");
  });

  it("approves only after the question, with the version it loaded", async () => {
    confirm.mockResolvedValueOnce(false);
    const wrapper = await open();
    await wrapper.get("[data-testid=approve]").trigger("click");
    await flushPromises();
    expect(rpc.admin.application.approve).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    rpc.admin.application.approve.mockResolvedValue({ ...request, status: "approved", version: 3 });
    await wrapper.get("[data-testid=approve]").trigger("click");
    await flushPromises();
    expect(rpc.admin.application.approve).toHaveBeenCalledWith({ id: request.id, expectedVersion: 2 });
    expect(wrapper.get("[data-testid=request-status]").text()).toBe("Approved");
    expect(wrapper.find("[data-testid=approve]").exists()).toBe(false);
  });

  it("rejects only with a reason", async () => {
    rpc.admin.application.reject.mockResolvedValue({ ...request, status: "rejected", decisionReason: "Send a lesson.", version: 3 });
    const wrapper = await open();
    await wrapper.get("[data-testid=reject]").trigger("click");
    await flushPromises();
    await sendReason();
    expect(rpc.admin.application.reject).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Give a reason");

    await typeReason("Send a lesson.");
    await sendReason();
    expect(rpc.admin.application.reject).toHaveBeenCalledWith({ id: request.id, expectedVersion: 2, reason: "Send a lesson." });
    expect(wrapper.get("[data-testid=request-status]").text()).toBe("Rejected");
  });

  it.each([
    ["APPLICATION_DECIDED", { status: "withdrawn" as const }, "The applicant withdrew this request."],
    ["APPLICATION_DECIDED", { status: "approved" as const }, "This request was already approved."],
    ["VERSION_CONFLICT", { version: 3 }, "This request changed while you were reading it."],
  ])("on a 409 %s says what happened and reads the request again", async (code, now, message) => {
    confirm.mockResolvedValue(true);
    rpc.admin.application.approve.mockRejectedValue(new ORPCError(code, { status: 409 }));
    const wrapper = await open();
    rpc.admin.application.get.mockResolvedValue({ ...request, ...now });
    await wrapper.get("[data-testid=approve]").trigger("click");
    await flushPromises();
    expect(rpc.admin.application.get).toHaveBeenCalledTimes(2);
    expect(wrapper.get("[data-testid=review-problem]").text()).toContain(message);
  });

  it("shows only 'admins only' on the server's 403", async () => {
    rpc.admin.application.get.mockRejectedValue(forbidden());
    const wrapper = await open();
    expect(wrapper.get("[data-testid=admin-only]").text()).toContain("This page is for admins only.");
    expect(wrapper.text()).not.toContain("SQL");
  });
});

describe("ApplicationList", () => {
  const list = { applications: [{ id: request.id, status: "pending", publicName: "Dara Sok", createdAt: request.createdAt, decidedAt: null }], page: 1, pageCount: 1, pendingCount: 1 };

  async function mountList() {
    const wrapper = await mountSuspended(ApplicationList, { route: "/" });
    await flushPromises();
    return wrapper;
  }

  it("lists requests with the waiting count and links to each", async () => {
    rpc.admin.application.list.mockResolvedValue(list);
    const wrapper = await mountList();
    expect(rpc.admin.application.list).toHaveBeenCalledWith({ page: 1 });
    expect(wrapper.get("[data-testid=pending-count]").text()).toBe("1 waiting");
    expect(wrapper.get("[data-testid=application-list] a").attributes("href")).toBe(`/admin/applications/${request.id}`);
  });

  it("shows no data and no grant form to an account the server refuses", async () => {
    rpc.admin.application.list.mockRejectedValue(forbidden());
    const wrapper = await mountList();
    expect(wrapper.find("[data-testid=admin-only]").exists()).toBe(true);
    expect(wrapper.find("form").exists()).toBe(false);
  });

  it.each([
    ["USER_NOT_FOUND", "No account has this email."],
    ["USER_NOT_VERIFIED", "hasn't verified its email"],
    ["ALREADY_AUTHOR", "already an author"],
    ["AUTHOR_REVOKED", "was revoked"],
    ["PUBLIC_NAME_NOT_ALLOWED", "isn't allowed"],
  ])("explains %s when granting by email", async (code, message) => {
    rpc.admin.application.list.mockResolvedValue(list);
    rpc.admin.author.grant.mockRejectedValue(new ORPCError(code, { status: 409 }));
    const wrapper = await mountList();
    const [email, publicName] = wrapper.findAll("form input");
    await email!.setValue("teacher@example.com");
    await publicName!.setValue("Teacher Dara");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(rpc.admin.author.grant).toHaveBeenCalledWith({ email: "teacher@example.com", publicName: "Teacher Dara" });
    expect(wrapper.get("[data-testid=grant-problem]").text()).toContain(message);
  });
});

describe("CategoryAdmin", () => {
  it("shows the message, and reads no list, for an account the server refuses", async () => {
    rpc.admin.application.list.mockRejectedValue(forbidden());
    const wrapper = await mountSuspended(CategoryAdmin);
    await flushPromises();
    expect(wrapper.find("[data-testid=admin-only]").exists()).toBe(true);
    expect(rpc.category.list).not.toHaveBeenCalled();
  });
});
