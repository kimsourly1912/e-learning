import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FixCertificateName from "~/features/certificates/components/FixCertificateName.vue";
import MyCertificates from "~/features/certificates/components/MyCertificates.vue";
import VerifiedCertificate from "~/features/certificates/components/VerifiedCertificate.vue";
import { formatIssuedOn } from "~/features/certificates/utils/format";

const rpc = vi.hoisted(() => ({
  admin: { certificate: { fixName: vi.fn() } },
  certificate: { verify: vi.fn(), download: vi.fn(), listMine: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const ID = "7GqLx2VbN9pRtY4kWm3sZa";
// 31 Dec 2026, 20:00 UTC is already 1 January 2027 in Cambodia (UTC+7).
const NEW_YEAR_IN_CAMBODIA = Date.UTC(2026, 11, 31, 20, 0, 0);

describe("formatIssuedOn", () => {
  it("prints the date in Cambodia time, like the PDF", () => {
    expect(formatIssuedOn(NEW_YEAR_IN_CAMBODIA)).toBe("1 January 2027");
    expect(formatIssuedOn(Date.UTC(2026, 11, 11, 3, 0, 0))).toBe("11 December 2026");
  });
});

describe("VerifiedCertificate", () => {
  const certificate = { status: "valid" as const, fullName: "Sok Dara", courseTitle: "SQL basics", authorName: "Dara Teaches", issuedAt: NEW_YEAR_IN_CAMBODIA, earnedBy: "exam" as const, courseTakenDown: false };

  it("shows the status, name, course and date, and links to the course while it is published", async () => {
    const wrapper = await mountSuspended(VerifiedCertificate, { props: { certificate: { ...certificate, courseId: "0190a1b2-0000-7000-8000-00000000000c" } } });
    expect(wrapper.get("[data-testid=verify-status]").text()).toBe("Valid");
    expect(wrapper.get("[data-testid=verify-name]").text()).toBe("Sok Dara");
    expect(wrapper.get("[data-testid=verify-course]").text()).toBe("SQL basics");
    expect(wrapper.get("[data-testid=verify-date]").text()).toBe("Issued on 1 January 2027");
    expect(wrapper.get("[data-testid=verify-earn]").attributes("href")).toBe("/courses/0190a1b2-0000-7000-8000-00000000000c");
  });

  it("says how it was earned: the exam, or every lesson", async () => {
    const exam = await mountSuspended(VerifiedCertificate, { props: { certificate: { ...certificate, courseId: null } } });
    expect(exam.get("[data-testid=verify-earned-by]").text()).toBe("for passing the final exam of");
    const lessons = await mountSuspended(VerifiedCertificate, { props: { certificate: { ...certificate, earnedBy: "lessons" as const, courseId: null } } });
    expect(lessons.get("[data-testid=verify-earned-by]").text()).toBe("for completing every lesson of");
  });

  it("says a taken-down course is no longer offered, links only to the catalog, and stays valid", async () => {
    const wrapper = await mountSuspended(VerifiedCertificate, { props: { certificate: { ...certificate, courseTakenDown: true, courseId: "0190a1b2-0000-7000-8000-00000000000c" } } });
    expect(wrapper.get("[data-testid=verify-status]").text()).toBe("Valid");
    expect(wrapper.get("[data-testid=verify-taken-down]").text()).toBe("This course is no longer offered");
    expect(wrapper.get("[data-testid=verify-earn]").attributes("href")).toBe("/courses");
  });

  it("links to the catalog when the course is no longer published", async () => {
    const wrapper = await mountSuspended(VerifiedCertificate, { props: { certificate: { ...certificate, courseId: null } } });
    expect(wrapper.get("[data-testid=verify-earn]").attributes("href")).toBe("/courses");
  });
});

describe("MyCertificates", () => {
  it("lists each certificate with its download and its verify link, and explains an empty list", async () => {
    const wrapper = await mountSuspended(MyCertificates, {
      props: { certificates: [{ id: ID, fullName: "Sok Dara", courseTitle: "SQL basics", issuedAt: NEW_YEAR_IN_CAMBODIA }] },
    });
    const item = wrapper.get(`[data-testid=my-certificate-${ID}]`);
    expect(item.text()).toContain("SQL basics");
    expect(item.get("[data-testid=certificate-download]").text()).toContain("Download PDF");
    expect(item.get("[data-testid=certificate-verify-link]").attributes("href")).toBe(`/verify/${ID}`);

    const empty = await mountSuspended(MyCertificates, { props: { certificates: [] } });
    expect(empty.text()).toContain("Finish a course to earn a certificate");
    expect(empty.find("[data-testid=my-certificates]").exists()).toBe(false);
  });
});

function conflict(currentVersion: number) {
  return new ORPCError("VERSION_CONFLICT", { status: 409, data: { currentVersion } });
}

describe("FixCertificateName", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    rpc.certificate.verify.mockResolvedValue({ status: "valid", fullName: "Sok Dra", courseTitle: "SQL basics", issuedAt: NEW_YEAR_IN_CAMBODIA, courseId: null });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  interface FillOptions {
    wrapper: Awaited<ReturnType<typeof mountSuspended>>;
    link: string;
    name: string;
  }

  async function fill(options: FillOptions) {
    const { wrapper, link, name } = options;
    await wrapper.get("[data-testid=fix-link]").setValue(link);
    await wrapper.get("[data-testid=fix-name]").setValue(name);
    await vi.advanceTimersByTimeAsync(500);
    await flushPromises();
  }

  it("reads the id from the pasted verify link, shows the certificate it found and sends the fix with version 1", async () => {
    rpc.admin.certificate.fixName.mockResolvedValue({ id: ID, fullName: "Sok Dara", nameCorrectedAt: 1, version: 2 });
    const wrapper = await mountSuspended(FixCertificateName);
    await fill({ wrapper, link: `https://learn.angder.app/verify/${ID}`, name: "Sok Dara" });
    expect(rpc.certificate.verify).toHaveBeenCalledWith({ certificateId: ID });
    expect(wrapper.get("[data-testid=fix-current-name]").text()).toBe("Sok Dra");

    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(rpc.admin.certificate.fixName).toHaveBeenCalledWith({ certificateId: ID, expectedVersion: 1, fullName: "Sok Dara" });
  });

  it("takes a bare id too, and sends the version of the fix it just made next time", async () => {
    rpc.admin.certificate.fixName.mockResolvedValue({ id: ID, fullName: "Sok Dara", nameCorrectedAt: 1, version: 2 });
    const wrapper = await mountSuspended(FixCertificateName);
    await fill({ wrapper, link: ID, name: "Sok Dara" });
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    await wrapper.get("[data-testid=fix-name]").setValue("Sok Dara Chan");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(rpc.admin.certificate.fixName).toHaveBeenLastCalledWith({ certificateId: ID, expectedVersion: 2, fullName: "Sok Dara Chan" });
  });

  it("doesn't send while the link isn't an id or the name isn't Latin", async () => {
    const wrapper = await mountSuspended(FixCertificateName);
    await fill({ wrapper, link: "https://learn.angder.app/courses/sql", name: "សុខ ដារ៉ា" });
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.text()).toContain("Paste the learner's verify link or the certificate id.");
    expect(wrapper.text()).toContain("Use Latin letters");
    expect(rpc.admin.certificate.fixName).not.toHaveBeenCalled();
    expect(rpc.certificate.verify).not.toHaveBeenCalled();
  });

  it("on a stale version reloads the certificate and waits for another press, which sends the server's version", async () => {
    rpc.admin.certificate.fixName.mockRejectedValueOnce(conflict(3)).mockResolvedValue({ id: ID, fullName: "Sok Dara", nameCorrectedAt: 1, version: 4 });
    const wrapper = await mountSuspended(FixCertificateName);
    await fill({ wrapper, link: ID, name: "Sok Dara" });
    rpc.certificate.verify.mockClear();

    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.get("[data-testid=fix-error]").text()).toContain("fixed since you opened it");
    expect(rpc.certificate.verify).toHaveBeenCalledTimes(1);
    expect(rpc.admin.certificate.fixName).toHaveBeenCalledTimes(1);

    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(rpc.admin.certificate.fixName).toHaveBeenLastCalledWith({ certificateId: ID, expectedVersion: 3, fullName: "Sok Dara" });
  });

  it("says so when no certificate has that id", async () => {
    rpc.certificate.verify.mockRejectedValue(new ORPCError("CERTIFICATE_NOT_FOUND", { status: 404 }));
    const wrapper = await mountSuspended(FixCertificateName);
    await fill({ wrapper, link: ID, name: "Sok Dara" });
    expect(wrapper.find("[data-testid=fix-missing]").exists()).toBe(true);
    expect(wrapper.get("[data-testid=fix-submit]").attributes("disabled")).toBeDefined();
  });
});

describe("FixCertificateName, an old sign-in", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    rpc.certificate.verify.mockResolvedValue({ status: "valid", fullName: "Sok Dra", courseTitle: "SQL basics", issuedAt: NEW_YEAR_IN_CAMBODIA, courseId: null });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("asks to sign in again on REAUTH_REQUIRED, and comes back here", async () => {
    rpc.admin.certificate.fixName.mockRejectedValue(new ORPCError("REAUTH_REQUIRED", { status: 403 }));
    const wrapper = await mountSuspended(FixCertificateName);
    await wrapper.get("[data-testid=fix-link]").setValue(ID);
    await wrapper.get("[data-testid=fix-name]").setValue("Sok Dara");
    await vi.advanceTimersByTimeAsync(500);
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.get("[data-testid=fix-error]").text()).toContain("Sign in again to do this.");
    const href = wrapper.get("[data-testid=fix-sign-in]").attributes("href");
    expect(href).toContain("/sign-in?");
    expect(href).toContain("reauth=");
  });
});
