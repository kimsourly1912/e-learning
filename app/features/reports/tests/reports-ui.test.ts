import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReportDialog from "~/features/reports/components/ReportDialog.vue";
import ReportQueue from "~/features/reports/components/ReportQueue.vue";
import { reportErrorMessage } from "~/features/reports/utils/messages";

const rpc = vi.hoisted(() => ({ report: { create: vi.fn(), listOpen: vi.fn(), resolve: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = "";
});

const group = { reportId: "11111111-1111-4111-8111-111111111111", nickname: "Rude_Name", stillInUse: true, reportCount: 3, firstReportedAt: Date.UTC(2026, 11, 10), lastReportedAt: Date.UTC(2026, 11, 12) };

describe("reportErrorMessage", () => {
  it("has its own message for each report error code", () => {
    const codes = ["NICKNAME_NOT_FOUND", "REPORT_SELF", "ALREADY_REPORTED", "EMAIL_NOT_VERIFIED", "RATE_LIMITED", "REPORT_RESOLVED", "NICKNAME_CHANGED", "REPORT_NOT_FOUND", "FORBIDDEN"];
    const messages = codes.map(reportErrorMessage);
    expect(new Set(messages).size).toBe(codes.length);
    expect(reportErrorMessage("SOMETHING_NEW")).toBe("Something went wrong. Try again.");
  });
});

describe("ReportDialog", () => {
  async function open() {
    const wrapper = await mountSuspended(ReportDialog, { props: { nickname: "Rude_Name" }, attachTo: document.body });
    await flushPromises();
    return wrapper;
  }
  const confirm = () => document.body.querySelector<HTMLButtonElement>("[data-testid=report-confirm]")!;

  it("asks first, then sends the nickname and closes", async () => {
    rpc.report.create.mockResolvedValue({ reported: true });
    const wrapper = await open();
    expect(document.body.querySelector("[data-testid=report-nickname]")?.textContent).toBe("Rude_Name");
    expect(rpc.report.create).not.toHaveBeenCalled();
    confirm().click();
    await flushPromises();
    expect(rpc.report.create).toHaveBeenCalledWith({ nickname: "Rude_Name" });
    expect(wrapper.emitted("reported")).toEqual([["Rude_Name"]]);
    expect(wrapper.emitted("sent")).toHaveLength(1);
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it.each([
    ["REPORT_SELF", 400],
    ["EMAIL_NOT_VERIFIED", 403],
    ["NICKNAME_NOT_FOUND", 404],
    ["RATE_LIMITED", 429],
  ])("shows the message for %s and stays open", async (code, status) => {
    rpc.report.create.mockRejectedValue(new ORPCError(code, { status }));
    const wrapper = await open();
    confirm().click();
    await flushPromises();
    expect(document.body.querySelector("[data-testid=report-error]")?.textContent).toContain(reportErrorMessage(code));
    expect(wrapper.emitted("close")).toBeUndefined();
    expect(wrapper.emitted("sent")).toBeUndefined();
  });

  it("treats a repeat as already reported: the button for that nickname goes off, no thank-you", async () => {
    rpc.report.create.mockRejectedValue(new ORPCError("ALREADY_REPORTED", { status: 409 }));
    const wrapper = await open();
    confirm().click();
    await flushPromises();
    expect(wrapper.emitted("reported")).toEqual([["Rude_Name"]]);
    expect(wrapper.emitted("sent")).toBeUndefined();
    expect(document.body.querySelector("[data-testid=report-error]")?.textContent).toContain("already reported");
  });
});

describe("ReportQueue", () => {
  it("lists each nickname with its count, and disables Reset when the learner changed it", async () => {
    rpc.report.listOpen.mockResolvedValue({ reports: [group, { ...group, reportId: "22222222-2222-4222-8222-222222222222", nickname: "Gone_Name", stillInUse: false, reportCount: 1 }] });
    const wrapper = await mountSuspended(ReportQueue);
    await flushPromises();
    const live = wrapper.get("[data-testid=report-Rude_Name]");
    expect(live.text()).toContain("3 reports");
    expect(live.get("[data-testid=report-reset]").attributes("disabled")).toBeUndefined();
    const gone = wrapper.get("[data-testid=report-Gone_Name]");
    expect(gone.text()).toContain("1 report ");
    expect(gone.get("[data-testid=report-reset]").attributes("disabled")).toBeDefined();
    expect(gone.get("[data-testid=report-dismiss]").attributes("disabled")).toBeUndefined();
  });

  const resetButton = (testId: string) => document.body.querySelector<HTMLButtonElement>(`[data-testid=${testId}]`);

  it("asks before a reset, naming the nickname, and Cancel resets nothing", async () => {
    rpc.report.listOpen.mockResolvedValue({ reports: [group] });
    const wrapper = await mountSuspended(ReportQueue, { attachTo: document.body });
    await flushPromises();
    await wrapper.get("[data-testid=report-reset]").trigger("click");
    await flushPromises();
    expect(document.body.querySelector("[data-testid=reset-nickname]")?.textContent).toBe("Rude_Name");
    expect(rpc.report.resolve).not.toHaveBeenCalled();
    resetButton("reset-cancel")!.click();
    await flushPromises();
    expect(rpc.report.resolve).not.toHaveBeenCalled();
    expect(wrapper.find("[data-testid=report-Rude_Name]").exists()).toBe(true);
  });

  it("shows the new nickname after a confirmed reset and removes the row", async () => {
    rpc.report.listOpen.mockResolvedValueOnce({ reports: [group] }).mockResolvedValueOnce({ reports: [] });
    rpc.report.resolve.mockResolvedValue({ status: "actioned", resolvedCount: 3, newNickname: "Learner4821" });
    const wrapper = await mountSuspended(ReportQueue, { attachTo: document.body });
    await flushPromises();
    await wrapper.get("[data-testid=report-reset]").trigger("click");
    await flushPromises();
    resetButton("reset-confirm")!.click();
    await flushPromises();
    expect(rpc.report.resolve).toHaveBeenCalledWith({ reportId: group.reportId, action: "reset" });
    expect(wrapper.get("[data-testid=report-decisions]").text()).toContain("Rude_Name is now Learner4821");
    expect(wrapper.find("[data-testid=report-Rude_Name]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=reports-empty]").exists()).toBe(true);
  });

  it("reads the list again when the last shown report is closed, so more waiting reports show", async () => {
    const next = { ...group, reportId: "33333333-3333-4333-8333-333333333333", nickname: "Next_Name" };
    rpc.report.listOpen.mockResolvedValueOnce({ reports: [group] }).mockResolvedValueOnce({ reports: [next] });
    rpc.report.resolve.mockResolvedValue({ status: "dismissed", resolvedCount: 1, newNickname: null });
    const wrapper = await mountSuspended(ReportQueue);
    await flushPromises();
    await wrapper.get("[data-testid=report-dismiss]").trigger("click");
    await flushPromises();
    expect(rpc.report.listOpen).toHaveBeenCalledTimes(2);
    expect(wrapper.find("[data-testid=report-Next_Name]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=reports-empty]").exists()).toBe(false);
  });

  it("dismisses without a new nickname", async () => {
    rpc.report.listOpen.mockResolvedValueOnce({ reports: [group] }).mockResolvedValueOnce({ reports: [] });
    rpc.report.resolve.mockResolvedValue({ status: "dismissed", resolvedCount: 1, newNickname: null });
    const wrapper = await mountSuspended(ReportQueue);
    await flushPromises();
    await wrapper.get("[data-testid=report-dismiss]").trigger("click");
    await flushPromises();
    expect(rpc.report.resolve).toHaveBeenCalledWith({ reportId: group.reportId, action: "dismiss" });
    expect(wrapper.get("[data-testid=report-decisions]").text()).toContain("Dismissed: Rude_Name stays");
  });

  it("shows the message and reads the list again on a 409", async () => {
    rpc.report.listOpen.mockResolvedValueOnce({ reports: [group] }).mockResolvedValueOnce({ reports: [] });
    rpc.report.resolve.mockRejectedValue(new ORPCError("REPORT_RESOLVED", { status: 409 }));
    const wrapper = await mountSuspended(ReportQueue);
    await flushPromises();
    await wrapper.get("[data-testid=report-dismiss]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=reports-problem]").text()).toContain(reportErrorMessage("REPORT_RESOLVED"));
    expect(rpc.report.listOpen).toHaveBeenCalledTimes(2);
    expect(wrapper.find("[data-testid=reports-empty]").exists()).toBe(true);
  });

  it("offers Try again when the queue can't be read, and doesn't call it empty", async () => {
    rpc.report.listOpen.mockRejectedValueOnce(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 })).mockResolvedValue({ reports: [group] });
    const wrapper = await mountSuspended(ReportQueue);
    await flushPromises();
    expect(wrapper.find("[data-testid=reports-empty]").exists()).toBe(false);
    await wrapper.get("[data-testid=reports-load-problem] button").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=report-Rude_Name]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=reports-load-problem]").exists()).toBe(false);
  });

  it("keeps what was decided when the read after it fails", async () => {
    rpc.report.listOpen.mockResolvedValueOnce({ reports: [group] }).mockRejectedValue(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    rpc.report.resolve.mockResolvedValue({ status: "dismissed", resolvedCount: 1, newNickname: null });
    const wrapper = await mountSuspended(ReportQueue);
    await flushPromises();
    await wrapper.get("[data-testid=report-dismiss]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=report-decisions]").text()).toContain("Dismissed");
    expect(wrapper.find("[data-testid=reports-load-problem]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=reports-empty]").exists()).toBe(false);
    expect(wrapper.emitted("decided")).toHaveLength(1);
  });

  it("explains to anyone but the author that the area is the author's", async () => {
    rpc.report.listOpen.mockRejectedValue(new ORPCError("FORBIDDEN", { status: 403 }));
    const wrapper = await mountSuspended(ReportQueue);
    await flushPromises();
    expect(wrapper.text()).toContain(reportErrorMessage("FORBIDDEN"));
  });
});
