import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MyApplication, MyApplicationView } from "#shared/contracts/author";
import BecomeAuthor from "~/features/authors/components/BecomeAuthor.vue";

const rpc = vi.hoisted(() => ({
  authorApplication: { mine: vi.fn(), submit: vi.fn(), withdraw: vi.fn() },
  me: { summary: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const turnstile = vi.hoisted(() => ({ token: { value: "token-1" as string | null }, failed: { value: false }, reset: vi.fn() }));
vi.mock("~/features/auth/composables/useTurnstile", () => ({ useTurnstile: () => turnstile }));

const getSession = vi.hoisted(() => vi.fn());
vi.mock("~/features/auth/utils/auth-client", () => ({ authClient: { getSession, useSession: () => ({ value: { data: null } }) } }));

const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));

const application: MyApplication = {
  id: "0190a1b2-0000-7000-8000-000000000001",
  status: "pending",
  publicName: "Dara Sok",
  teaches: "SQL <b>for</b> beginners",
  sampleUrl: "https://example.com/video",
  createdAt: Date.UTC(2026, 11, 20),
  decidedAt: null,
  decisionReason: null,
  version: 3,
};

const view = (change: Partial<MyApplicationView> = {}): MyApplicationView => ({ applicationsOpen: true, canApply: true, reapplyAt: null, application: null, revoked: null, ...change });

beforeEach(() => {
  vi.resetAllMocks();
  turnstile.token.value = "token-1";
  rpc.me.summary.mockResolvedValue({ signedIn: true, isAuthor: false, isAdmin: false, applicationsOpen: true, applicationStatus: "none", courses: [], ownedCourseIds: [], points: null, profile: null, continueLearning: null, reapplyAt: null });
  getSession.mockResolvedValue({ data: { user: { emailVerified: true } }, error: null });
});

async function open(answer: MyApplicationView) {
  rpc.authorApplication.mine.mockResolvedValue(answer);
  const wrapper = await mountSuspended(BecomeAuthor);
  await flushPromises();
  return wrapper;
}

async function fill(wrapper: Awaited<ReturnType<typeof open>>) {
  const inputs = wrapper.findAll("input");
  await inputs[0]!.setValue("  Dara   Sok ");
  await wrapper.get("textarea").setValue("SQL for beginners");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

describe("BecomeAuthor states", () => {
  it("shows the form when the server says the account may apply", async () => {
    const wrapper = await open(view());
    expect(wrapper.find("[data-testid=apply-form]").exists()).toBe(true);
    expect(wrapper.findAll("input")).toHaveLength(2);
    // Nothing else is asked: the form needs no other answer.
    expect(rpc.me.summary).not.toHaveBeenCalled();
  });

  it("shows a waiting request as text, with Withdraw", async () => {
    const wrapper = await open(view({ canApply: false, application }));
    expect(wrapper.get("[data-testid=apply-waiting]").text()).toContain("SQL <b>for</b> beginners");
    expect(wrapper.find("b").exists()).toBe(false);
    expect(wrapper.find("[data-testid=apply-withdraw]").exists()).toBe(true);
  });

  it("shows a rejection's reason and the date to apply again, also while applications are closed", async () => {
    const rejected = { ...application, status: "rejected" as const, decidedAt: Date.UTC(2026, 11, 21), decisionReason: "Send <i>one</i> lesson." };
    const wrapper = await open(view({ applicationsOpen: false, canApply: false, application: rejected, reapplyAt: Date.UTC(2027, 0, 20) }));
    expect(wrapper.get("[data-testid=apply-reason]").text()).toBe("Send <i>one</i> lesson.");
    expect(wrapper.get("[data-testid=apply-again]").text()).toContain("20 January 2027");
  });

  it("shows a revoked author the admin's reason as text, also while applications are closed", async () => {
    const wrapper = await open(view({ applicationsOpen: false, canApply: false, revoked: { reason: "Copied <b>lessons</b>." } }));
    expect(wrapper.get("[data-testid=apply-revoked]").text()).toContain("You are no longer an author");
    expect(wrapper.get("[data-testid=revoked-reason]").text()).toBe("Copied <b>lessons</b>.");
    expect(wrapper.find("b").exists()).toBe(false);
  });

  it("says applications are closed", async () => {
    const wrapper = await open(view({ applicationsOpen: false, canApply: false }));
    expect(wrapper.get("[data-testid=apply-closed]").text()).toContain("Applications are closed");
  });

  it("sends an unverified account to verify, by a full page load", async () => {
    getSession.mockResolvedValue({ data: { user: { emailVerified: false } }, error: null });
    const wrapper = await open(view({ canApply: false }));
    expect(wrapper.get("[data-testid=apply-verify] a").attributes("href")).toBe("/verify-email?returnTo=/become-an-author");
  });

  it("sends an author to the author area", async () => {
    rpc.me.summary.mockResolvedValue({ signedIn: true, isAuthor: true });
    const wrapper = await open(view({ canApply: false }));
    expect(wrapper.get("[data-testid=apply-author] a").attributes("href")).toBe("/author");
  });

  it("says nothing more for any other refusal", async () => {
    const wrapper = await open(view({ canApply: false }));
    expect(wrapper.get("[data-testid=apply-refused]").text()).toBe("You can't send a request from this account.");
  });
});

describe("BecomeAuthor sending", () => {
  it("sends the trimmed fields with the token, leaving an empty link out", async () => {
    rpc.authorApplication.submit.mockResolvedValue(view({ canApply: false, application }));
    const wrapper = await open(view());
    await fill(wrapper);
    expect(rpc.authorApplication.submit).toHaveBeenCalledWith({ publicName: "Dara Sok", teaches: "SQL for beginners", turnstileToken: "token-1" });
    expect(wrapper.find("[data-testid=apply-waiting]").exists()).toBe(true);
  });

  it.each([["PUBLIC_NAME_NOT_ALLOWED", 400], ["TURNSTILE_FAILED", 400], ["RATE_LIMITED", 429]])(
    "keeps what was typed and gets a new token after %s",
    async (code, status) => {
      rpc.authorApplication.submit.mockRejectedValue(new ORPCError(code, { status }));
      const wrapper = await open(view());
      await fill(wrapper);
      expect(turnstile.reset).toHaveBeenCalledTimes(1);
      expect(wrapper.find("[data-testid=apply-notice]").exists()).toBe(true);
      expect((wrapper.findAll("input")[0]!.element as HTMLInputElement).value).toBe("  Dara   Sok ");
    },
  );

  it("sends nothing without a token", async () => {
    turnstile.token.value = null;
    const wrapper = await open(view());
    await fill(wrapper);
    expect(rpc.authorApplication.submit).not.toHaveBeenCalled();
    expect(wrapper.get("[data-testid=apply-notice]").text()).toContain("complete the check");
  });
});

describe("BecomeAuthor withdrawing", () => {
  it("asks first, then sends the version it loaded", async () => {
    confirm.mockResolvedValue(true);
    rpc.authorApplication.withdraw.mockResolvedValue(view({ application: { ...application, status: "withdrawn" } }));
    const wrapper = await open(view({ canApply: false, application }));
    await wrapper.get("[data-testid=apply-withdraw]").trigger("click");
    await flushPromises();
    expect(rpc.authorApplication.withdraw).toHaveBeenCalledWith({ id: application.id, expectedVersion: 3 });
    expect(wrapper.find("[data-testid=apply-form]").exists()).toBe(true);
  });

  it("withdraws nothing when the answer is no", async () => {
    confirm.mockResolvedValue(false);
    const wrapper = await open(view({ canApply: false, application }));
    await wrapper.get("[data-testid=apply-withdraw]").trigger("click");
    await flushPromises();
    expect(rpc.authorApplication.withdraw).not.toHaveBeenCalled();
  });
});
