import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAuditEvent, AdminCourseReportGroup, AdminStatsView } from "#shared/contracts/admin";
import AdminAuditPage from "~/features/admin/components/AdminAuditPage.vue";
import AdminStats from "~/features/admin/components/AdminStats.vue";
import CourseReports from "~/features/admin/components/CourseReports.vue";

// M28 (decision 0078): the reported courses, the audit log and the site's counts.

const rpc = vi.hoisted(() => ({
  admin: {
    courseReport: { list: vi.fn(), dismiss: vi.fn() },
    course: { takeDown: vi.fn() },
    audit: { list: vi.fn() },
    stats: { overview: vi.fn() },
  },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));

enableAutoUnmount(afterEach);

const failure = (code: string, status: number) => new ORPCError(code, { status });
const inBody = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid=${testId}]`);

const reported: AdminCourseReportGroup = {
  courseId: "0190a1b2-0000-7000-8000-00000000000c",
  title: "SQL basics",
  ownerId: "user-1",
  ownerName: "Dara Teaches",
  courseStatus: "published",
  takenDown: false,
  courseVersion: 4,
  reportCount: 3,
  reasons: [{ reason: "copied", count: 2 }, { reason: "other", count: 1 }],
  notes: [{ reason: "other", note: "<img src=x onerror=alert(1)> stolen", createdAt: Date.UTC(2026, 11, 20) }],
  firstReportedAt: Date.UTC(2026, 11, 18),
  lastReportedAt: Date.UTC(2026, 11, 20),
  lastResolvedAt: null,
};
const listOf = (courses: AdminCourseReportGroup[]) => ({ courses, page: 1, pageCount: 1, total: courses.length });

beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = "";
  rpc.admin.courseReport.list.mockResolvedValue(listOf([reported]));
});

describe("CourseReports", () => {
  async function open(query = "") {
    const wrapper = await mountSuspended(CourseReports, { route: `/admin/reports${query}`, attachTo: document.body });
    await flushPromises();
    return wrapper;
  }

  it("shows the course, its owner, the reasons and the notes as text", async () => {
    const wrapper = await open();
    expect(rpc.admin.courseReport.list).toHaveBeenCalledWith({ page: 1, status: "open" });
    expect(wrapper.get("[data-testid=course-report-owner]").attributes("href")).toBe("/admin/users/user-1");
    expect(wrapper.text()).toContain("3 reports");
    expect(wrapper.text()).toContain("It is copied from someone else: 2");
    expect(wrapper.get("[data-testid=course-report-note]").text()).toBe("<img src=x onerror=alert(1)> stolen");
    expect(wrapper.find("img").exists()).toBe(false);
  });

  it.each([
    ["?view=closed", "dismissed"],
    ["?view=closed&outcome=actioned", "actioned"],
  ])("reads %s as %s, with nothing to decide", async (query, status) => {
    const wrapper = await open(query);
    expect(rpc.admin.courseReport.list).toHaveBeenCalledWith({ page: 1, status });
    expect(wrapper.find("[data-testid=course-report-dismiss]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=course-report-takedown]").exists()).toBe(false);
  });

  it("asks before a dismiss, saying how many, and sends the number shown", async () => {
    confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    rpc.admin.courseReport.dismiss.mockResolvedValue({ closedCount: 3 });
    const wrapper = await open();
    await wrapper.get("[data-testid=course-report-dismiss]").trigger("click");
    await flushPromises();
    expect(rpc.admin.courseReport.dismiss).not.toHaveBeenCalled();
    expect(confirm.mock.calls[0]![0]).toMatchObject({ title: "Dismiss 3 reports?" });
    await wrapper.get("[data-testid=course-report-dismiss]").trigger("click");
    await flushPromises();
    expect(rpc.admin.courseReport.dismiss).toHaveBeenCalledWith({ courseId: reported.courseId, reportCount: 3 });
    expect(rpc.admin.courseReport.list).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["REPORTS_CHANGED", "New reports came in."],
    ["REPORT_RESOLVED", "Someone already dealt with these reports."],
  ])("on %s says so and reads the list again", async (code, message) => {
    confirm.mockResolvedValue(true);
    rpc.admin.courseReport.dismiss.mockRejectedValue(failure(code, 409));
    const wrapper = await open();
    await wrapper.get("[data-testid=course-report-dismiss]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=course-reports-notice]").text()).toContain(message);
    expect(rpc.admin.courseReport.list).toHaveBeenCalledTimes(2);
  });

  it("takes down with the course's version and a reason", async () => {
    rpc.admin.course.takeDown.mockResolvedValue({});
    const wrapper = await open();
    await wrapper.get("[data-testid=course-report-takedown]").trigger("click");
    await flushPromises();
    const box = document.body.querySelector("textarea")!;
    box.value = "Copied from elsewhere.";
    box.dispatchEvent(new Event("input"));
    await flushPromises();
    document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
    expect(rpc.admin.course.takeDown).toHaveBeenCalledWith({ id: reported.courseId, expectedVersion: 4, reason: "Copied from elsewhere." });
    expect(rpc.admin.courseReport.list).toHaveBeenCalledTimes(2);
  });

  it("says nothing is waiting", async () => {
    rpc.admin.courseReport.list.mockResolvedValue(listOf([]));
    const wrapper = await open();
    expect(wrapper.get("[data-testid=course-reports-empty]").text()).toContain("No open course reports.");
  });

  it("shows only 'admins only' on the server's 403", async () => {
    rpc.admin.courseReport.list.mockRejectedValue(failure("FORBIDDEN", 403));
    const wrapper = await open();
    expect(wrapper.find("[data-testid=admin-only]").exists()).toBe(true);
    expect(inBody("course-reports")).toBeNull();
  });
});

const event: AdminAuditEvent = {
  id: "e1",
  // 23 Dec 2026, 20:30 UTC is 03:30 the next day in Cambodia.
  createdAt: Date.UTC(2026, 11, 23, 20, 30),
  action: "admin.course.takeDown",
  actor: { kind: "account", userId: "user-9", email: "boss@example.com", publicName: "Boss" },
  targetType: "course",
  targetId: "0190a1b2-0000-7000-8000-00000000000c",
  canOpenTarget: true,
};
const auditOf = (events: AdminAuditEvent[]) => ({ events, page: 1, pageCount: 1, total: events.length });

describe("AdminAuditPage", () => {
  async function open(query = "") {
    const wrapper = await mountSuspended(AdminAuditPage, { route: `/admin/audit${query}`, attachTo: document.body });
    await flushPromises();
    return wrapper;
  }

  it("shows the Cambodia time, plain words, the actor and a link to the target", async () => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([event]));
    const wrapper = await open();
    const row = wrapper.get("[data-testid=audit-row]").text();
    expect(row).toContain("24 Dec 2026, 03:30");
    expect(row).toContain("Took a course down");
    expect(row).toContain("boss@example.com");
    expect(row).toContain("Boss");
    expect(wrapper.get("[data-testid=audit-target-link]").attributes("href")).toBe(`/admin/courses?courseId=${event.targetId}`);
  });

  it("names a deleted account and the script, and links no target that can't be opened", async () => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([
      { ...event, id: "e1", actor: { kind: "deleted" }, canOpenTarget: false },
      { ...event, id: "e2", actor: { kind: "script" }, action: "admin.grant", targetType: "user", targetId: "u1", canOpenTarget: false },
    ]));
    const wrapper = await open();
    expect(wrapper.text()).toContain("Deleted account");
    expect(wrapper.text()).toContain("Owner's script");
    expect(wrapper.find("[data-testid=audit-target-link]").exists()).toBe(false);
  });

  it("sends the filters and page from the address, and drops what isn't one", async () => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([]));
    const wrapper = await open("?page=2&action=certificate.fixName&targetType=course&from=2026-12-01&to=2026-02-30&actorId=user-9&targetId=abc");
    expect(rpc.admin.audit.list).toHaveBeenCalledWith({ page: 2, action: "certificate.fixName", targetType: "course", from: "2026-12-01", to: undefined, actorId: "user-9", targetId: "abc" });
    expect(wrapper.find("[data-testid=audit-actor-filter]").exists()).toBe(true);
    expect(wrapper.get("[data-testid=audit-empty]").text()).toBe("Nothing matches.");
  });

  it("asks nothing when the first day is after the last", async () => {
    const wrapper = await open("?from=2026-12-05&to=2026-12-01");
    expect(wrapper.text()).toContain("The first day is after the last day.");
    expect(rpc.admin.audit.list).not.toHaveBeenCalled();
  });
});

describe("AdminStats", () => {
  const stats: AdminStatsView = {
    accounts: { total: 12, verified: 10, admins: 1, activeAuthors: 3, revokedAuthors: 0, suspended: 2 },
    courses: { draft: 4, published: 5, unpublished: 1, takenDown: 1 },
    learners: 7,
    certificates: 6,
    pendingApplications: 2,
    openNicknameReports: 1,
    openCourseReports: 3,
  };

  it("shows the counts, linking each to its list where there is one", async () => {
    rpc.admin.stats.overview.mockResolvedValue(stats);
    const wrapper = await mountSuspended(AdminStats);
    await flushPromises();
    expect(wrapper.get("[data-testid='stat-Suspended'] a").attributes("href")).toBe("/admin/users?filter=suspended");
    expect(wrapper.get("[data-testid='stat-Course reports'] a").attributes("href")).toBe("/admin/reports");
    expect(wrapper.get("[data-testid='stat-Learners']").text()).toContain("7");
    expect(wrapper.find("[data-testid='stat-Learners'] a").exists()).toBe(false);
  });

  it("shows nothing to an account the server refuses", async () => {
    rpc.admin.stats.overview.mockRejectedValue(failure("FORBIDDEN", 403));
    const wrapper = await mountSuspended(AdminStats);
    await flushPromises();
    expect(wrapper.text()).toBe("");
  });
});
