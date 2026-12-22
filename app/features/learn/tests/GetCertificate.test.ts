import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CERTIFICATE_CLAIM_STATES } from "#shared/exams";
import type { CertificateClaimState } from "#shared/exams";
import GetCertificate from "~/features/learn/components/GetCertificate.vue";

// M21 part B: the Get certificate panel on the course page of a course with the exam off. One test per state the
// server can send, and the press: a double press, a refusal and a certificate that already exists.

const rpc = vi.hoisted(() => ({ certificate: { claim: vi.fn() }, profile: { get: vi.fn(), update: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const COURSE_ID = "0190a1b2-0000-7000-8000-00000000000c";
const CERTIFICATE_ID = "7GqLx2VbN9pRtY4kWm3sZa";

beforeEach(() => {
  vi.resetAllMocks();
  rpc.profile.get.mockResolvedValue({ version: 1 });
});

interface MountOptions {
  state: CertificateClaimState;
  certificateId?: string | null;
  lessonsLeft?: number;
}

async function mountPanel(options: MountOptions) {
  const { state, certificateId = null, lessonsLeft = 0 } = options;
  const wrapper = await mountSuspended(GetCertificate, { props: { courseId: COURSE_ID, state, certificateId, lessonsLeft } });
  await flushPromises();
  return wrapper;
}

describe("GetCertificate states", () => {
  it("covers every state the server can send", () => {
    expect(CERTIFICATE_CLAIM_STATES).toEqual(["locked", "needs_name", "verify_email", "ready", "issued"]);
  });

  it("locked: says how many lessons are left, with no button", async () => {
    const many = await mountPanel({ state: "locked", lessonsLeft: 3 });
    expect(many.get("[data-testid=get-certificate-locked]").text()).toBe("Finish the last 3 lessons to get your certificate.");
    expect(many.find("[data-testid=get-certificate-button]").exists()).toBe(false);
    const one = await mountPanel({ state: "locked", lessonsLeft: 1 });
    expect(one.get("[data-testid=get-certificate-locked]").text()).toBe("Finish the last lesson to get your certificate.");
  });

  it("needs_name: shows the name form, and asks the page to refresh once the name is saved", async () => {
    rpc.profile.update.mockResolvedValue({ version: 2, certificateName: "Sok Dara" });
    const wrapper = await mountPanel({ state: "needs_name" });
    expect(wrapper.find("[data-testid=get-certificate-button]").exists()).toBe(false);
    await wrapper.get("[data-testid=certificate-name]").setValue("Sok Dara");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(rpc.profile.update).toHaveBeenCalledWith({ expectedVersion: 1, certificateName: "Sok Dara" });
    expect(wrapper.emitted("changed")).toHaveLength(1);
  });

  it("verify_email: asks to verify the email, with no button", async () => {
    const wrapper = await mountPanel({ state: "verify_email" });
    expect(wrapper.get("[data-testid=get-certificate-verify-email]").text()).toContain("Verify your email");
    expect(wrapper.find("[data-testid=get-certificate-button]").exists()).toBe(false);
  });

  it("ready: shows Get certificate", async () => {
    const wrapper = await mountPanel({ state: "ready" });
    expect(wrapper.get("[data-testid=get-certificate-button]").text()).toBe("Get certificate");
  });

  it("issued: links to the verify page of the certificate", async () => {
    const wrapper = await mountPanel({ state: "issued", certificateId: CERTIFICATE_ID });
    expect(wrapper.get("[data-testid=certificate-verify-link]").attributes("href")).toBe(`/verify/${CERTIFICATE_ID}`);
    expect(wrapper.find("[data-testid=get-certificate-button]").exists()).toBe(false);
  });
});

describe("GetCertificate press", () => {
  it("claims once on a double press and then shows the certificate link", async () => {
    let resolveClaim!: (value: unknown) => void;
    rpc.certificate.claim.mockReturnValue(new Promise((resolve) => { resolveClaim = resolve; }));
    const wrapper = await mountPanel({ state: "ready" });
    const button = wrapper.get("[data-testid=get-certificate-button]");
    await button.trigger("click");
    await button.trigger("click");
    expect(rpc.certificate.claim).toHaveBeenCalledTimes(1);
    expect(rpc.certificate.claim).toHaveBeenCalledWith({ courseId: COURSE_ID });
    resolveClaim({ id: CERTIFICATE_ID, fullName: "Sok Dara", courseTitle: "Intro", issuedAt: 1 });
    await flushPromises();
    expect(wrapper.get("[data-testid=certificate-verify-link]").attributes("href")).toBe(`/verify/${CERTIFICATE_ID}`);
    expect(wrapper.emitted("changed")).toHaveLength(1);
  });

  it("shows the same certificate when the server already had one (a second tab pressed first)", async () => {
    rpc.certificate.claim.mockResolvedValue({ id: CERTIFICATE_ID, fullName: "Sok Dara", courseTitle: "Intro", issuedAt: 1 });
    const first = await mountPanel({ state: "ready" });
    const second = await mountPanel({ state: "ready" });
    await first.get("[data-testid=get-certificate-button]").trigger("click");
    await second.get("[data-testid=get-certificate-button]").trigger("click");
    await flushPromises();
    for (const panel of [first, second]) {
      expect(panel.get("[data-testid=certificate-verify-link]").attributes("href")).toBe(`/verify/${CERTIFICATE_ID}`);
    }
  });

  it.each([
    ["CERTIFICATE_LESSONS_LEFT", 409, "You have lessons left to finish first."],
    ["CERTIFICATE_NAME_REQUIRED", 409, "Type your full name for the certificate first."],
    ["EMAIL_NOT_VERIFIED", 403, "Verify your email first."],
    ["CERTIFICATE_NEEDS_EXAM", 409, "The author turned on a final exam for this course. Pass it to get the certificate."],
  ])("a %s refusal shows a message and asks the page for the real state", async (code, status, message) => {
    rpc.certificate.claim.mockRejectedValue(new ORPCError(code, { status }));
    const wrapper = await mountPanel({ state: "ready" });
    await wrapper.get("[data-testid=get-certificate-button]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=get-certificate-error]").text()).toContain(message);
    expect(wrapper.emitted("changed")).toHaveLength(1);
    expect(wrapper.find("[data-testid=certificate-verify-link]").exists()).toBe(false);
  });
});
