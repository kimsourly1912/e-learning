import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminApplicationView, AdminAuthorLookupView } from "#shared/contracts/admin";
import { setSignedIn } from "~/features/auth";
import AdminAuthorsPage from "~/features/admin/components/AdminAuthorsPage.vue";
import GrantAuthorForm from "~/features/admin/components/GrantAuthorForm.vue";
import ApplicationList from "~/features/admin/components/ApplicationList.vue";
import ApplicationReview from "~/features/admin/components/ApplicationReview.vue";
import CategoryAdmin from "~/features/admin/components/CategoryAdmin.vue";

const rpc = vi.hoisted(() => ({
  admin: { application: { list: vi.fn(), get: vi.fn(), approve: vi.fn(), reject: vi.fn() }, author: { grant: vi.fn(), lookup: vi.fn() } },
  category: { list: vi.fn() },
  me: { summary: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

enableAutoUnmount(afterEach);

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
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
  document.body.innerHTML = "";
  rpc.admin.application.get.mockResolvedValue(request);
});

async function open() {
  const wrapper = await mountSuspended(ApplicationReview, { props: { id: request.id }, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

const rejectForm = () => document.body.querySelector<HTMLFormElement>("form")!;
const inBody = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid=${testId}]`);
const nameBox = () => document.body.querySelector<HTMLInputElement>("form input")!;
async function sendApproval() {
  rejectForm().dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}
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

  it("approves from the dialog, with the request's name in the field", async () => {
    const wrapper = await open();
    await wrapper.get("[data-testid=approve]").trigger("click");
    await flushPromises();
    expect(rpc.admin.application.approve).not.toHaveBeenCalled();
    expect(nameBox().value).toBe(request.publicName);

    rpc.admin.application.approve.mockResolvedValue({ ...request, status: "approved", version: 3 });
    await sendApproval();
    expect(rpc.admin.application.approve).toHaveBeenCalledWith({ id: request.id, expectedVersion: 2, publicName: request.publicName });
    expect(wrapper.get("[data-testid=request-status]").text()).toBe("Approved");
    expect(wrapper.find("[data-testid=approve]").exists()).toBe(false);
  });

  it.each([
    ["PUBLIC_NAME_TAKEN", "Another author already uses this name"],
    ["PUBLIC_NAME_RESERVED", "kept for the site"],
    ["USER_SUSPENDED", "This account is suspended. Lift the suspension first."],
    ["AUTHOR_REVOKED", "was revoked"],
    ["USER_NOT_VERIFIED", "hasn't verified its email"],
  ])("keeps the approval open and says why on %s", async (code, message) => {
    rpc.admin.application.approve.mockRejectedValue(new ORPCError(code, { status: 409 }));
    const wrapper = await open();
    await wrapper.get("[data-testid=approve]").trigger("click");
    await flushPromises();
    await sendApproval();
    expect(inBody("approve-problem")?.textContent).toContain(message);
    expect(wrapper.get("[data-testid=request-status]").text()).toBe("Waiting");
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
    rpc.admin.application.approve.mockRejectedValue(new ORPCError(code, { status: 409 }));
    const wrapper = await open();
    rpc.admin.application.get.mockResolvedValue({ ...request, ...now });
    await wrapper.get("[data-testid=approve]").trigger("click");
    await flushPromises();
    await sendApproval();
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

  it("keeps the tab in the address of its page links", async () => {
    rpc.admin.application.list.mockResolvedValue({ ...list, page: 2, pageCount: 3 });
    const wrapper = await mountSuspended(ApplicationList, { route: "/admin/authors?view=requests&page=2" });
    await flushPromises();
    expect(rpc.admin.application.list).toHaveBeenCalledWith({ page: 2 });
    expect(wrapper.get("[data-testid=page-previous]").attributes("href")).toBe("/admin/authors?view=requests");
    expect(wrapper.get("[data-testid=page-next]").attributes("href")).toBe("/admin/authors?view=requests&page=3");
  });

  it("shows no data and no grant form to an account the server refuses", async () => {
    rpc.admin.application.list.mockRejectedValue(forbidden());
    const wrapper = await mountRequests();
    expect(wrapper.find("[data-testid=admin-only]").exists()).toBe(true);
    expect(wrapper.find("form").exists()).toBe(false);
  });

  const person: AdminAuthorLookupView = { userId: "user-1", nickname: "Dara", emailVerified: true, authorStatus: "none", suspended: false, refusal: null };

  async function mountRequests() {
    const wrapper = await mountSuspended(AdminAuthorsPage, { route: "/admin/authors?view=requests" });
    await flushPromises();
    return wrapper;
  }

  async function submitGrant() {
    const wrapper = await mountRequests();
    await wrapper.get("[data-testid=grant-open]").trigger("click");
    await flushPromises();
    // The form is in a dialog, outside the page's own element.
    const form = wrapper.getComponent(GrantAuthorForm);
    const [email, publicName] = form.findAll("input");
    await email!.setValue("teacher@example.com");
    await publicName!.setValue("Teacher Dara");
    await form.get("form").trigger("submit");
    await flushPromises();
    return wrapper;
  }
  const grantButton = () => inBody("grant-confirm") as HTMLButtonElement;

  it("shows who the email belongs to first, and grants only when confirmed", async () => {
    rpc.admin.application.list.mockResolvedValue(list);
    rpc.admin.author.lookup.mockResolvedValue(person);
    rpc.admin.author.grant.mockResolvedValue({ publicName: "Teacher Dara", closedApplication: false });
    await submitGrant();
    expect(rpc.admin.author.lookup).toHaveBeenCalledWith({ email: "teacher@example.com" });
    expect(inBody("grant-person")?.textContent).toContain("Dara");
    expect(inBody("grant-person")?.textContent).toContain("Not an author");
    expect(rpc.admin.author.grant).not.toHaveBeenCalled();
    grantButton().click();
    await flushPromises();
    expect(rpc.admin.author.grant).toHaveBeenCalledWith({ email: "teacher@example.com", publicName: "Teacher Dara" });
    expect(inBody("grant-person")).toBeNull();
    // The open list reads again.
    expect(rpc.admin.application.list).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["USER_NOT_VERIFIED", "hasn't verified its email"],
    ["ALREADY_AUTHOR", "already an author"],
    ["AUTHOR_REVOKED", "was revoked"],
    ["USER_SUSPENDED", "This account is suspended. Lift the suspension first."],
  ] as const)("shows the refusal %s and can't be confirmed", async (refusal, message) => {
    rpc.admin.application.list.mockResolvedValue(list);
    rpc.admin.author.lookup.mockResolvedValue({ ...person, refusal });
    await submitGrant();
    expect(inBody("grant-refusal")?.textContent).toContain(message);
    expect(grantButton().disabled).toBe(true);
  });

  it("says when no account has the email", async () => {
    rpc.admin.application.list.mockResolvedValue(list);
    rpc.admin.author.lookup.mockRejectedValue(new ORPCError("USER_NOT_FOUND", { status: 404 }));
    await submitGrant();
    expect(inBody("grant-problem")?.textContent).toContain("No account has this email.");
    expect(inBody("grant-person")).toBeNull();
  });

  it.each([
    ["PUBLIC_NAME_NOT_ALLOWED", "isn't allowed"],
    ["PUBLIC_NAME_RESERVED", "This name uses a word kept for the site."],
    ["PUBLIC_NAME_TAKEN", "Another author already uses this name, or one that looks the same."],
  ])("explains %s from the grant", async (code, message) => {
    rpc.admin.application.list.mockResolvedValue(list);
    rpc.admin.author.lookup.mockResolvedValue(person);
    rpc.admin.author.grant.mockRejectedValue(new ORPCError(code, { status: 409 }));
    await submitGrant();
    grantButton().click();
    await flushPromises();
    expect(inBody("grant-dialog-problem")?.textContent).toContain(message);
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
