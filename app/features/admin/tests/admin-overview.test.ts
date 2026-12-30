import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminStatsView } from "#shared/contracts/admin";
import AdminMenu from "~/components/AdminMenu.vue";
import AdminSubBar from "~/components/AdminSubBar.vue";
import AdminLayout from "~/layouts/admin.vue";
import { useAdminOverview } from "~/features/admin";
import { setSignedIn } from "~/features/auth";
import AdminOverviewPage from "~/features/admin/components/AdminOverviewPage.vue";

// The counts the admin menu, its small-screen button and the Overview share (decisions 0084, 0088).

const rpc = vi.hoisted(() => ({ admin: { stats: { overview: vi.fn() }, audit: { list: vi.fn() } } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

enableAutoUnmount(afterEach);

const stats: AdminStatsView = {
  accounts: { total: 12, verified: 10, admins: 1, activeAuthors: 3, revokedAuthors: 1, suspended: 2 },
  courses: { draft: 4, published: 9, unpublished: 1, takenDown: 1, openToLearners: 5 },
  learners: 7,
  certificates: 6,
  pendingApplications: 2,
  openNicknameReports: 1,
  openCourseReports: 3,
};
const nothingWaiting: AdminStatsView = { ...stats, pendingApplications: 0, openNicknameReports: 0, openCourseReports: 0 };
const failure = (code: string, status: number) => new ORPCError(code, { status });

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  useAdminOverview().reset();
  rpc.admin.stats.overview.mockResolvedValue(stats);
  rpc.admin.audit.list.mockResolvedValue({ events: [], page: 1, pageCount: 1, total: 0 });
});

/** The layout asks in the app; here the test does. */
async function openOverview() {
  await useAdminOverview().load();
  const wrapper = await mountSuspended(AdminOverviewPage, { route: "/admin" });
  await flushPromises();
  return wrapper;
}

describe("AdminOverviewPage", () => {
  it("shows what waits, each with a Review link, and four numbers that open their pages", async () => {
    const wrapper = await openOverview();
    const row = (label: string) => wrapper.get(`[data-testid='stat-${label}']`);
    expect(row("Author requests").text()).toContain("2 author requests to review");
    expect(row("Nickname reports").text()).toContain("1 nickname report to review");
    expect(row("Author requests").get("a").attributes("href")).toBe("/admin/authors?view=requests");
    expect(row("Course reports").get("a").attributes("href")).toBe("/admin/reports");
    expect(row("Nickname reports").get("a").attributes("href")).toBe("/admin/reports?tab=nicknames");
    for (const [label, value, href] of [
      ["Active authors", "3", "/admin/authors"],
      ["Published courses", "5", "/admin/courses?state=published"],
      ["Learners", "7", "/admin/users"],
      ["Certificates", "6", "/admin/certificates"],
    ] as const) {
      expect(row(label).text()).toContain(value);
      expect(row(label).get("a").attributes("href")).toBe(href);
    }
    expect(wrapper.find("[data-testid=nothing-waiting]").exists()).toBe(false);
  });

  it("hides what has nothing waiting, and says so when that is everything", async () => {
    rpc.admin.stats.overview.mockResolvedValue({ ...nothingWaiting, openCourseReports: 1 });
    const some = await openOverview();
    expect(some.find("[data-testid='stat-Course reports']").exists()).toBe(true);
    expect(some.find("[data-testid='stat-Author requests']").exists()).toBe(false);
    rpc.admin.stats.overview.mockResolvedValue(nothingWaiting);
    const wrapper = await openOverview();
    expect(wrapper.get("[data-testid=nothing-waiting]").text()).toBe("You're all caught up.");
  });

  it("shows the 5 newest events with who did them; a failure there leaves the numbers", async () => {
    const events = Array.from({ length: 6 }, (_, n) => ({
      id: String(n), createdAt: Date.UTC(2026, 11, 23, 7, 5), action: "course.takeDown", targetType: "course", targetId: "c", targetName: "Intro to SQL", canOpenTarget: true,
      actor: n === 0 ? { kind: "account" as const, userId: "u", email: "dara@example.com", publicName: "Dara" } : { kind: "deleted" as const },
    }));
    rpc.admin.audit.list.mockResolvedValue({ events, page: 1, pageCount: 1, total: 6 });
    const rows = (await openOverview()).findAll("[data-testid=activity-row]");
    expect(rows).toHaveLength(5);
    expect(rows[0]!.text()).toContain("Dara · 23 Dec 2026, 2:05 PM");
    expect(rows[1]!.text()).toContain("Deleted account");
    rpc.admin.audit.list.mockRejectedValue(failure("INTERNAL_SERVER_ERROR", 500));
    const wrapper = await openOverview();
    expect(wrapper.text()).toContain("Something went wrong.");
    expect(wrapper.find("[data-testid='stat-Learners']").exists()).toBe(true);
  });

  it("shows an error with Try again", async () => {
    rpc.admin.stats.overview.mockRejectedValueOnce(failure("INTERNAL_SERVER_ERROR", 500)).mockResolvedValue(stats);
    const wrapper = await openOverview();
    expect(wrapper.text()).toContain("Something went wrong.");
    await wrapper.findAll("button").find((button) => button.text() === "Try again")!.trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid='stat-Learners']").exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Something went wrong.");
  });

  it("tells a refused account so, with no number", async () => {
    await useAdminOverview().load();
    rpc.admin.stats.overview.mockRejectedValue(failure("FORBIDDEN", 403));
    const wrapper = await openOverview();
    expect(wrapper.get("[data-testid=admin-only]").text()).toContain("This page is for admins only.");
    expect(wrapper.findAll("[data-testid^=stat-]")).toEqual([]);
    expect(useAdminOverview().waiting.value).toEqual({ authors: 0, reports: 0 });
  });
});

describe("the counts in the menu", () => {
  const mount = () => mountSuspended(AdminMenu, { route: "/admin" });
  const link = (wrapper: Awaited<ReturnType<typeof mount>>, id: string) => wrapper.get(`[data-testid=admin-menu-${id}]`);

  it("are added up on the small-screen button, and said aloud", async () => {
    await useAdminOverview().load();
    const button = (await mountSuspended(AdminSubBar, { route: "/admin" })).get("[data-testid=admin-pages]");
    expect(button.text()).toBe("Overview 6 waiting");
    expect(button.attributes("aria-label")).toBe("Admin pages, now on Overview, 6 waiting");
  });

  it("shows waiting requests on Authors and both kinds of report on Reports, and says so aloud", async () => {
    await useAdminOverview().load();
    const wrapper = await mount();
    expect(link(wrapper, "authors").text()).toContain("2");
    expect(link(wrapper, "authors").attributes("aria-label")).toBe("Authors, 2 waiting");
    expect(link(wrapper, "reports").text()).toContain("4");
    expect(link(wrapper, "reports").attributes("aria-label")).toBe("Reports, 4 waiting");
  });

  it("shows no badge at 0", async () => {
    rpc.admin.stats.overview.mockResolvedValue(nothingWaiting);
    await useAdminOverview().load();
    const wrapper = await mount();
    expect(link(wrapper, "authors").text()).toBe("Authors");
    expect(link(wrapper, "reports").text()).toBe("Reports");
    expect(link(wrapper, "reports").attributes("aria-label")).toBeUndefined();
  });

  it("keeps the old numbers until the newest answer, and ignores an older one that arrives late", async () => {
    const overview = useAdminOverview();
    await overview.load();
    const wrapper = await mount();
    const answers: ((value: AdminStatsView) => void)[] = [];
    rpc.admin.stats.overview.mockImplementation(() => new Promise<AdminStatsView>((resolve) => answers.push(resolve)));
    const older = overview.load();
    const newer = overview.load();
    await flushPromises();
    expect(link(wrapper, "authors").text()).toContain("2");

    answers[1]!({ ...stats, pendingApplications: 8 });
    await newer;
    answers[0]!({ ...stats, pendingApplications: 5 });
    await older;
    await flushPromises();
    expect(link(wrapper, "authors").attributes("aria-label")).toBe("Authors, 8 waiting");
  });
});

describe("the admin layout", () => {
  it("asks for the counts once when it mounts and once when the page changes, and forgets them when it goes", async () => {
    const wrapper = await mountSuspended(AdminLayout, { route: "/admin", global: { stubs: { SiteHeader: true, SkipLink: true } } });
    await flushPromises();
    expect(rpc.admin.stats.overview).toHaveBeenCalledTimes(1);

    await useRouter().push("/admin/courses");
    await flushPromises();
    expect(rpc.admin.stats.overview).toHaveBeenCalledTimes(2);

    // A change in the query is the same page.
    await useRouter().push("/admin/courses?page=2");
    await flushPromises();
    expect(rpc.admin.stats.overview).toHaveBeenCalledTimes(2);

    wrapper.unmount();
    expect(useAdminOverview().stats.value).toBeNull();
  });
});
