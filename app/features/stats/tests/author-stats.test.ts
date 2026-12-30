import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import type { CourseStats, StatsOverview } from "#shared/contracts/stats";
import AuthorStatsCards from "~/features/stats/components/AuthorStatsCards.vue";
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

describe("AuthorStatsCards", () => {
  it("shows the totals, a card per course with the most learners first, and only names courses nobody started", async () => {
    const stats: StatsOverview = {
      courses: [
        course({ courseId: "b", title: "Draft course", status: "draft" }),
        course({ courseId: "c", title: "Git", learners: 1, lessonCompletions: 1 }),
        course({ courseId: "a", title: "SQL basics", learners: 5, lessonCompletions: 20, passedTries: 3, closedTries: 4, passRatePercent: 75, passedLearners: 2 }),
      ],
      totals: { learners: 6, lessonCompletions: 21, passedTries: 3, closedTries: 4, passRatePercent: 75, passedLearners: 2 },
    };
    const wrapper = await mountSuspended(AuthorStatsCards, { props: { stats } });
    const tile = (id: string) => wrapper.get(`[data-testid=stats-tile-${id}]`).text();
    expect(["learners", "completions", "passed", "pass-rate"].map(tile)).toEqual(["6", "21", "2", "75%"]);
    // Learner totals count each person once, which the note explains.
    expect(wrapper.get("[data-testid=stats-totals-note]").text()).toContain("counts once");

    const cards = wrapper.findAll("[data-testid=stats-row]");
    expect(cards.map((card) => card.get("h3").text())).toEqual(["SQL basics", "Git"]);
    expect(cards[0]!.text()).toContain("published");
    expect(cards[0]!.findAll("[data-testid=stats-value]").map((cell) => cell.text())).toEqual(["5", "20", "2"]);
    expect(cards[0]!.get("[data-testid=stats-tries]").text()).toBe("75% · 3 of 4 tries");
    // No closed try: words, not 0%.
    expect(cards[1]!.get("[data-testid=stats-tries]").text()).toBe("No finished exam tries yet");

    const notStarted = wrapper.findAll("[data-testid=stats-not-started]");
    expect(notStarted).toHaveLength(1);
    expect(notStarted[0]!.text()).toContain("Draft course");
    expect(notStarted[0]!.text()).toContain("draft");
  });

  it("shows an empty state, and no numbers, when there are no courses", async () => {
    const wrapper = await mountSuspended(AuthorStatsCards, { props: { stats: { courses: [], totals: zero } } });
    expect(wrapper.get("[data-testid=stats-empty]").text()).toContain("No courses yet");
    expect(wrapper.find("[data-testid=stats-totals]").exists()).toBe(false);
  });
});
