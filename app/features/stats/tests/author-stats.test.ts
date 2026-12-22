import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import type { CourseStats, StatsOverview } from "#shared/contracts/stats";
import AuthorStatsTable from "~/features/stats/components/AuthorStatsTable.vue";
import { passRateLabel } from "~/features/stats/utils/format";

const zero = { learners: 0, lessonCompletions: 0, passedTries: 0, closedTries: 0, passRatePercent: null, passedLearners: 0 };
const course = (over: Partial<CourseStats>): CourseStats => ({ courseId: "c1", title: "SQL basics", status: "published", ...zero, ...over });

describe("passRateLabel", () => {
  it("shows a dash when no try has closed, and a whole percent otherwise", () => {
    expect(passRateLabel(null)).toBe("—");
    expect(passRateLabel(0)).toBe("0%");
    expect(passRateLabel(67)).toBe("67%");
  });
});

describe("AuthorStatsTable", () => {
  it("shows one row per course with every number, and a totals row", async () => {
    const stats: StatsOverview = {
      courses: [
        course({ courseId: "a", title: "SQL basics", learners: 5, lessonCompletions: 20, passedTries: 3, closedTries: 4, passRatePercent: 75, passedLearners: 3 }),
        course({ courseId: "b", title: "Draft course", status: "draft" }),
      ],
      totals: { learners: 6, lessonCompletions: 21, passedTries: 3, closedTries: 4, passRatePercent: 75, passedLearners: 3 },
    };
    const wrapper = await mountSuspended(AuthorStatsTable, { props: { stats } });
    const rows = wrapper.findAll("[data-testid=stats-row]");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain("SQL basics");
    expect(rows[0]!.text()).toContain("published");
    expect(rows[0]!.findAll("[data-testid=stats-value]").map((cell) => cell.text())).toEqual(["5", "20", "75%", "3 / 4", "3"]);
    // No closed try: the pass rate is a dash, not 0%.
    expect(rows[1]!.findAll("[data-testid=stats-value]").map((cell) => cell.text())).toEqual(["0", "0", "—", "0 / 0", "0"]);
    expect(rows[1]!.text()).toContain("draft");
    const totals = wrapper.get("[data-testid=stats-totals]");
    expect(totals.text()).toContain("All courses");
    expect(totals.findAll("[data-testid=stats-value]").map((cell) => cell.text())).toEqual(["6", "21", "75%", "3 / 4", "3"]);
    // The three tiles repeat the totals row.
    expect(wrapper.get("[data-testid=stats-tile-learners]").text()).toBe("6");
    expect(wrapper.get("[data-testid=stats-tile-completions]").text()).toBe("21");
    expect(wrapper.get("[data-testid=stats-tile-pass-rate]").text()).toBe("75%");
    // Learner totals count each person once, which the note explains.
    expect(wrapper.get("[data-testid=stats-totals-note]").text()).toContain("counts once");
  });

  it("shows an empty state, and no table, when there are no courses", async () => {
    const wrapper = await mountSuspended(AuthorStatsTable, { props: { stats: { courses: [], totals: zero } } });
    expect(wrapper.get("[data-testid=stats-empty]").text()).toContain("No courses yet");
    expect(wrapper.find("table").exists()).toBe(false);
    expect(wrapper.find("[data-testid=stats-tiles]").exists()).toBe(false);
  });
});
