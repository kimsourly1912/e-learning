import { parseDate } from "@internationalized/date";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUDIT_FILTER_ACTIONS } from "#shared/contracts/admin";
import type { AdminAuditEvent, AdminCourseReportGroup } from "#shared/contracts/admin";
import { setSignedIn } from "~/features/auth";
import AdminAuditPage from "~/features/admin/components/AdminAuditPage.vue";
import { auditDays } from "~/features/admin/utils/audit-feed";
import { auditActionGroups } from "~/features/admin/utils/audit-labels";
import AdminReportsPage from "~/features/admin/components/AdminReportsPage.vue";
import { dayRangePresets } from "~/features/admin/utils/day-range";
import CourseReports from "~/features/admin/components/CourseReports.vue";

// M28 (decision 0078): the reported courses and the audit log.

const rpc = vi.hoisted(() => ({
  admin: {
    courseReport: { list: vi.fn(), dismiss: vi.fn() },
    course: { takeDown: vi.fn() },
    audit: { list: vi.fn() },
    stats: { overview: vi.fn() },
  },
  report: { listOpen: vi.fn() },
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
  state: "published",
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
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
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
    ["published", "published"],
    ["unpublished", "unpublished"],
    ["takenDown", "taken down"],
    ["hidden", "hidden"],
  ] as const)("shows one badge for a %s course, with the link and Take down that fit", async (state, label) => {
    rpc.admin.courseReport.list.mockResolvedValue(listOf([{ ...reported, state }]));
    const wrapper = await open();
    const card = wrapper.get("[data-testid=course-report]");
    expect(card.text()).toContain(label);
    expect(card.find("[data-testid=open-course]").exists()).toBe(state === "published");
    if (state === "published") expect(card.get("[data-testid=open-course]").attributes()).toMatchObject({ href: `/courses/${reported.courseId}`, target: "_blank" });
    expect(card.find("[data-testid=course-report-takedown]").exists()).toBe(state !== "takenDown");
    // A closed card keeps them too.
    const closed = await open("?view=closed");
    expect(closed.find("[data-testid=open-course]").exists()).toBe(state === "published");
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

  it("leads back from a page whose last course was dealt with", async () => {
    rpc.admin.courseReport.list.mockResolvedValue({ ...listOf([]), page: 2 });
    const wrapper = await open("?view=closed&page=2");
    expect(wrapper.get("[data-testid=course-reports-empty]").text()).toBe("Nothing on this page.");
    expect(wrapper.get("[data-testid=first-page]").attributes("href")).toBe("/admin/reports?view=closed");
  });

  it("shows 3 notes until asked for the rest, and says when there is none", async () => {
    const notes = Array.from({ length: 5 }, (_, n) => ({ reason: "other" as const, note: `Note ${n}`, createdAt: n }));
    rpc.admin.courseReport.list.mockResolvedValue(listOf([{ ...reported, notes }, { ...reported, courseId: "c2", notes: [] }]));
    const wrapper = await open();
    expect(wrapper.findAll("[data-testid=course-report-note]")).toHaveLength(3);
    await wrapper.get("[data-testid=course-report-more]").trigger("click");
    expect(wrapper.findAll("[data-testid=course-report-note]")).toHaveLength(5);
    expect(wrapper.find("[data-testid=course-report-more]").exists()).toBe(false);
    expect(wrapper.findAll("[data-testid=course-report-no-notes]")).toHaveLength(1);
  });

  it("shows an error with Try again", async () => {
    rpc.admin.courseReport.list.mockRejectedValueOnce(failure("INTERNAL_SERVER_ERROR", 500));
    const wrapper = await open();
    expect(wrapper.find("[data-testid=course-reports-empty]").exists()).toBe(false);
    await wrapper.findAll("button").find((button) => button.text() === "Try again")!.trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=course-report]").exists()).toBe(true);
  });

  it("shows only 'admins only' on the server's 403", async () => {
    rpc.admin.courseReport.list.mockRejectedValue(failure("FORBIDDEN", 403));
    const wrapper = await open();
    expect(wrapper.find("[data-testid=admin-only]").exists()).toBe(true);
    expect(inBody("course-reports")).toBeNull();
  });
});

describe("AdminReportsPage", () => {
  async function open(query = "") {
    const wrapper = await mountSuspended(AdminReportsPage, { route: `/admin/reports${query}`, attachTo: document.body });
    await flushPromises();
    return wrapper;
  }

  it("opens on courses, and on nicknames from the address, reading only the open tab", async () => {
    rpc.report.listOpen.mockResolvedValue({ reports: [] });
    const wrapper = await open();
    expect(wrapper.find("[data-testid=course-report]").exists()).toBe(true);
    expect(rpc.report.listOpen).not.toHaveBeenCalled();
    wrapper.unmount();
    rpc.admin.courseReport.list.mockClear();
    const nicknames = await open("?tab=nicknames");
    expect(nicknames.find("[data-testid=reports-empty]").exists()).toBe(true);
    expect(rpc.admin.courseReport.list).not.toHaveBeenCalled();
  });

  it("reads the counts again after a decision, so the tabs and the menu are right", async () => {
    confirm.mockResolvedValue(true);
    rpc.admin.courseReport.dismiss.mockResolvedValue({ closedCount: 3 });
    const wrapper = await open();
    expect(rpc.admin.stats.overview).not.toHaveBeenCalled();
    await wrapper.get("[data-testid=course-report-dismiss]").trigger("click");
    await flushPromises();
    expect(rpc.admin.stats.overview).toHaveBeenCalledTimes(1);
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
  targetName: "Intro to SQL",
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
    const group = wrapper.get("[data-testid=audit-feed] ol[aria-label='24 Dec 2026']");
    const entry = group.get("[data-testid=audit-row]");
    expect(entry.get("time").text()).toBe("3:30:00 AM");
    expect(entry.get("time").attributes("datetime")).toBe("2026-12-23T20:30:00.000Z");
    const row = entry.text();
    expect(row).toContain("Took a course down");
    expect(entry.get("[data-testid=audit-actor]").text()).toBe("by Boss");
    expect(row).not.toContain("boss@example.com");
    expect(row).not.toContain(event.targetId);
    const target = entry.get("[data-testid=audit-target-link]");
    expect(target.text()).toBe("Intro to SQL");
    expect(target.attributes("href")).toBe(`/admin/courses?courseId=${event.targetId}`);
  });

  it("shows the event range for the current page and separates Cambodia dates", async () => {
    const earlier = { ...event, id: "e2", createdAt: Date.UTC(2026, 11, 23, 16, 59) };
    rpc.admin.audit.list.mockResolvedValue({ ...auditOf([event, earlier]), page: 2, pageCount: 2, total: 12 });
    const wrapper = await open("?page=2");
    expect(wrapper.get("[data-testid=audit-total]").text()).toBe("Showing 11–12 of 12 events");
    expect(wrapper.findAll("[data-testid=audit-feed] h2").map((heading) => heading.text())).toEqual(["24 Dec 2026", "23 Dec 2026"]);
    expect(wrapper.get("[data-testid=page-previous]").attributes("href")).toBe("/admin/audit");
  });

  it("folds repeats of one action into one row that opens to every time, and counts every event", async () => {
    const question = { ...event, action: "question.create", targetType: "question", targetName: null, canOpenTarget: false };
    rpc.admin.audit.list.mockResolvedValue(auditOf([
      question,
      { ...question, id: "e2", targetId: "other-question", createdAt: question.createdAt - 1000 },
      { ...question, id: "e3", targetId: "third-question", createdAt: question.createdAt - 61_000 },
    ]));
    const wrapper = await open();
    const row = wrapper.get("[data-testid=audit-row]");
    expect(wrapper.findAll("[data-testid=audit-row]")).toHaveLength(1);
    expect(wrapper.get("[data-testid=audit-total]").text()).toBe("3 events");
    const repeats = row.get("[data-testid=audit-repeats]");
    expect(repeats.text()).toBe("3 times");
    expect(row.findAll("time")).toHaveLength(1);
    await repeats.trigger("click");
    expect(repeats.attributes("aria-expanded")).toBe("true");
    expect(row.findAll("ul time").map((time) => time.text())).toEqual(["3:30:00 AM", "3:29:59 AM", "3:28:59 AM"]);
  });

  const deletedActor: AdminAuditEvent["actor"] = { kind: "deleted" };
  it.each([
    ["another course", {}, { targetId: "other-course" }],
    ["another person", {}, { actor: { kind: "account", userId: "u2", email: "two@example.com", publicName: null } as const }],
    ["another action", {}, { action: "admin.course.restore" }],
    ["work much earlier", {}, { createdAt: event.createdAt - 11 * 60_000 }],
    ["deleted accounts, who may be two people", { actor: deletedActor }, { actor: deletedActor }],
  ])("keeps %s in a row of its own", (_name, first, second) => {
    const events = [{ ...event, ...first }, { ...event, id: "e2", ...second }];
    expect(auditDays({ events, now: event.createdAt })[0]!.entries).toHaveLength(2);
  });

  it("says a category without a name was deleted since", async () => {
    const category = { ...event, targetType: "category", targetName: null, canOpenTarget: false };
    rpc.admin.audit.list.mockResolvedValue(auditOf([{ ...category, action: "category.create" }, { ...category, id: "e2", action: "category.reorder", targetId: "all" }]));
    const rows = (await open()).findAll("[data-testid=audit-row]");
    expect(rows[0]!.text()).toContain("(deleted since)");
    expect(rows[1]!.text()).not.toContain("(deleted since)");
  });

  it("calls the last two Cambodia days Today and Yesterday", () => {
    // 3:30 AM on 24 Dec in Cambodia.
    const events = [0, 1, 2].map((days) => ({ ...event, id: `d${days}`, createdAt: event.createdAt - days * 86_400_000 }));
    expect(auditDays({ events, now: event.createdAt }).map(({ name, date }) => [name, date])).toEqual([["Today", "24 Dec 2026"], ["Yesterday", "23 Dec 2026"], [null, "22 Dec 2026"]]);
  });

  it("puts every action in the filter once, under a heading", () => {
    const groups = auditActionGroups(AUDIT_FILTER_ACTIONS);
    expect(groups.flatMap(({ items }) => items.map(({ value }) => value)).sort()).toEqual([...AUDIT_FILTER_ACTIONS].sort());
    const last = groups.at(-1)!;
    expect(last.items.map(({ value }) => value).sort()).toEqual(["admin.certificate.fixName", "admin.courseReport.dismiss", "certificate.fixName", "report.dismiss", "report.reset"]);
  });

  it("names a deleted account and the script, and links no target that can't be opened", async () => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([
      { ...event, id: "e1", actor: { kind: "deleted" }, targetName: null, canOpenTarget: false },
      { ...event, id: "e2", actor: { kind: "script" }, action: "admin.grant", targetType: "user", targetId: "u1", targetName: null, canOpenTarget: false },
      { ...event, id: "e3", action: "question.create", targetType: "question", targetName: null, canOpenTarget: false },
    ]));
    const wrapper = await open();
    expect(wrapper.text()).toContain("Deleted account");
    expect(wrapper.text()).toContain("Owner's script");
    expect(wrapper.text()).toContain("Added a question");
    expect(wrapper.text()).not.toContain(event.targetId);
    expect(wrapper.find("[data-testid=audit-target-details]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=audit-target-link]").exists()).toBe(false);
  });

  it("sends the filters and page from the address, and drops what isn't one", async () => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([]));
    const wrapper = await open("?page=2&action=certificate.fixName&targetType=course&from=2026-12-01&to=2026-02-30&actorId=user-9&targetId=abc");
    expect(rpc.admin.audit.list).toHaveBeenCalledWith({ page: 2, action: "certificate.fixName", targetType: "course", from: "2026-12-01", to: undefined, actorId: "user-9", targetId: "abc" });
    expect(wrapper.find("[data-testid=audit-actor-filter]").exists()).toBe(true);
    expect(wrapper.get("[data-testid=audit-empty]").text()).toBe("Nothing matches.");
  });

  it("resets every filter and the page in one step, from the bar or the empty box, and shows the button only then", async () => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([]));
    const wrapper = await open("?page=2&action=certificate.fixName&targetType=course&from=2026-12-01&to=2026-12-02&actorId=user-9&targetId=abc");
    expect(wrapper.findAll("button").filter((button) => button.text() === "Reset filters")).toHaveLength(2);
    await wrapper.get("[data-testid=reset-filters]").trigger("click");
    await vi.waitFor(() => expect(rpc.admin.audit.list).toHaveBeenLastCalledWith({ page: 1 }));
    await flushPromises();
    expect(useRouter().currentRoute.value.fullPath).toBe("/admin/audit");
    expect(wrapper.text()).not.toContain("Reset filters");
  });

  it("finds an action by typing in the list", async () => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([]));
    const wrapper = await open();
    await wrapper.get("[aria-label='Filter by action']").trigger("click");
    await flushPromises();
    const search = document.querySelector<HTMLInputElement>("input[placeholder='Search actions']")!;
    // The list is as wide as its longest action, not as its field (app.config.ts).
    expect(search.closest("[data-slot=content]")!.classList.contains("w-max")).toBe(true);
    search.value = "pdf";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() => expect([...document.querySelectorAll("[role=option]")].map((option) => option.textContent?.trim())).toEqual(["Removed a lesson PDF", "Uploaded a lesson PDF"]));
  });

  it("picks a range of days in one field, and clears it", async () => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([]));
    const wrapper = await open("?from=2026-11-20&to=2026-11-21&page=2");
    const field = wrapper.get("[data-testid=date-range]");
    expect(field.text()).toBe("20 Nov – 21 Nov 2026");

    const pick = (day: string) => {
      const cell = document.querySelector<HTMLElement>(`[data-testid=date-range-calendar] [data-value="${day}"]:not([data-outside-view])`);
      // A real click focuses the day first, which the calendar counts on.
      cell!.focus();
      cell!.click();
      return flushPromises();
    };
    await field.trigger("click");
    await flushPromises();
    await pick("2026-11-03");
    // Half a range asks nothing.
    expect(rpc.admin.audit.list).toHaveBeenCalledTimes(1);
    await pick("2026-11-09");
    await vi.waitFor(() => expect(rpc.admin.audit.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, from: "2026-11-03", to: "2026-11-09" })));
    expect(rpc.admin.audit.list).toHaveBeenCalledTimes(2);
    expect(field.text()).toBe("3 Nov – 9 Nov 2026");

    await field.trigger("click");
    await flushPromises();
    [...document.querySelectorAll<HTMLElement>("[data-testid=date-range-preset]")].find((button) => button.textContent?.trim() === "Any date")!.click();
    await vi.waitFor(() => expect(rpc.admin.audit.list).toHaveBeenLastCalledWith(expect.objectContaining({ from: undefined, to: undefined })));
    expect(field.text()).toBe("Any date");
  });

  it("offers quick choices up to today, one of them at the start of a year", () => {
    expect(dayRangePresets(parseDate("2027-01-03"))).toEqual([
      { label: "Any date" },
      { label: "Today", from: "2027-01-03", to: "2027-01-03" },
      { label: "Yesterday", from: "2027-01-02", to: "2027-01-02" },
      { label: "Last 7 days", from: "2026-12-28", to: "2027-01-03" },
      { label: "Last 30 days", from: "2026-12-05", to: "2027-01-03" },
      { label: "This month", from: "2027-01-01", to: "2027-01-03" },
    ]);
  });

  it.each([["?from=2026-11-20", "From 20 Nov 2026"], ["?to=2026-11-20", "Until 20 Nov 2026"], ["?from=2025-12-30&to=2026-01-02", "30 Dec 2025 – 2 Jan 2026"], ["?from=2026-11-20&to=2026-11-20", "20 Nov 2026"]])("names the days of %s", async (query, text) => {
    rpc.admin.audit.list.mockResolvedValue(auditOf([]));
    expect((await open(query)).get("[data-testid=date-range]").text()).toBe(text);
  });

  it("asks nothing when the first day is after the last", async () => {
    const wrapper = await open("?from=2026-12-05&to=2026-12-01");
    expect(wrapper.text()).toContain("The first day is after the last day.");
    expect(rpc.admin.audit.list).not.toHaveBeenCalled();
  });
});
