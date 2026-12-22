import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import { BADGE_IDS } from "#shared/points";
import BoardTable from "~/features/leaderboard/components/BoardTable.vue";
import MyPoints from "~/features/leaderboard/components/MyPoints.vue";
import PlaceCard from "~/features/leaderboard/components/PlaceCard.vue";
import { BADGE_INFO, formatWeekStart } from "~/features/leaderboard/utils/badges";

const entries = [
  { rank: 1, nickname: "Sok_Dara", avatarId: "owl" as const, points: 40, isMe: false },
  { rank: 2, nickname: "Learner4821", avatarId: "fox" as const, points: 25, isMe: true },
];

describe("BoardTable", () => {
  it("shows rank, nickname and points, marks your row, and offers a report on the others only", async () => {
    const wrapper = await mountSuspended(BoardTable, { props: { entries, canReport: true, reported: new Set<string>(), emptyTitle: "Empty", testId: "board" } });
    const rows = wrapper.findAll("[data-testid=board-row]");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain("Sok_Dara");
    expect(rows[0]!.text()).toContain("40 pts");
    expect(rows[1]!.attributes("data-me")).toBe("true");
    expect(rows[0]!.find("[data-testid=board-report]").exists()).toBe(true);
    expect(rows[1]!.find("[data-testid=board-report]").exists()).toBe(false);
  });

  it("hides the report buttons when the caller can't report, and turns one off once reported", async () => {
    const visitor = await mountSuspended(BoardTable, { props: { entries, canReport: false, reported: new Set<string>(), emptyTitle: "Empty", testId: "board" } });
    expect(visitor.find("[data-testid=board-report]").exists()).toBe(false);
    const done = await mountSuspended(BoardTable, { props: { entries, canReport: true, reported: new Set(["Sok_Dara"]), emptyTitle: "Empty", testId: "board" } });
    expect(done.get("[data-testid=board-report]").attributes("disabled")).toBeDefined();
    expect(done.get("[data-testid=board-report]").text()).toBe("Reported");
  });

  it("sends the nickname when Report is pressed", async () => {
    const wrapper = await mountSuspended(BoardTable, { props: { entries, canReport: true, reported: new Set<string>(), emptyTitle: "Empty", testId: "board" } });
    await wrapper.get("[data-testid=board-report]").trigger("click");
    expect(wrapper.emitted("report")).toEqual([["Sok_Dara"]]);
  });

  it("says so when the board is empty", async () => {
    const wrapper = await mountSuspended(BoardTable, { props: { entries: [], canReport: false, reported: new Set<string>(), emptyTitle: "Nobody yet", testId: "board" } });
    const panel = wrapper.get("[data-testid=board-empty]");
    expect(panel.get("h2").text()).toBe("Nobody yet");
    expect(panel.find("svg path").exists()).toBe(true);
  });
});

describe("PlaceCard", () => {
  const base = { emailVerified: true, hidden: false, points: 0, rank: null };

  it("shows the rank and points", async () => {
    const wrapper = await mountSuspended(PlaceCard, { props: { me: { ...base, points: 25, rank: 2 }, scope: "this week" } });
    expect(wrapper.get("[data-testid=place-rank]").text()).toContain("#2");
    expect(wrapper.get("[data-testid=place-rank]").text()).toContain("25 points");
  });

  it("asks an unverified learner to verify, before anything else", async () => {
    const wrapper = await mountSuspended(PlaceCard, { props: { me: { ...base, emailVerified: false, hidden: true }, scope: "all time" } });
    expect(wrapper.find("[data-testid=place-unverified]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=place-hidden]").exists()).toBe(false);
  });

  it("tells a hidden learner they are hidden and links to settings", async () => {
    const wrapper = await mountSuspended(PlaceCard, { props: { me: { ...base, hidden: true, points: 30 }, scope: "this week" } });
    expect(wrapper.get("[data-testid=place-hidden]").text()).toContain("hidden");
    expect(wrapper.find("a[href='/settings']").exists()).toBe(true);
  });

  it("invites a learner without points to earn some", async () => {
    const wrapper = await mountSuspended(PlaceCard, { props: { me: base, scope: "this week" } });
    expect(wrapper.get("[data-testid=place-none]").text()).toContain("Earn points to join");
  });

  it("links a verified learner to My learning, and an unverified one only to settings", async () => {
    const verified = await mountSuspended(PlaceCard, { props: { me: { ...base, points: 25, rank: 2 }, scope: "this week" } });
    expect(verified.get("[data-testid=place-continue]").attributes("href")).toBe("/my-learning");
    expect(verified.get("[data-testid=place-continue]").text()).toBe("Continue learning");
    const unverified = await mountSuspended(PlaceCard, { props: { me: { ...base, emailVerified: false }, scope: "this week" } });
    expect(unverified.find("[data-testid=place-continue]").exists()).toBe(false);
  });
});

describe("MyPoints", () => {
  const points = { emailVerified: true, totalPoints: 125, weekPoints: 30, currentStreak: 1, longestStreak: 4, badges: [] };

  it("shows total and weekly points and both streaks", async () => {
    const wrapper = await mountSuspended(MyPoints, { props: { points } });
    expect(wrapper.get("[data-testid=points-total]").text()).toBe("125");
    expect(wrapper.get("[data-testid=points-week]").text()).toBe("30");
    expect(wrapper.get("[data-testid=points-streak]").text()).toBe("1 day");
    expect(wrapper.get("[data-testid=points-longest]").text()).toBe("4 days");
    expect(wrapper.find("[data-testid=points-unverified]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=badges-empty]").exists()).toBe(true);
  });

  it("explains that earlier work is paid at verification", async () => {
    const wrapper = await mountSuspended(MyPoints, { props: { points: { ...points, emailVerified: false } } });
    expect(wrapper.get("[data-testid=points-unverified]").text()).toContain("paid when you verify");
  });

  it("shows a card for each badge, with the week of a weekly badge", async () => {
    const badges = [
      { badge: "first_lesson" as const, awardedAt: 1, weekStart: null },
      { badge: "weekly_top_10" as const, awardedAt: 2, weekStart: "2026-12-07" },
    ];
    const wrapper = await mountSuspended(MyPoints, { props: { points: { ...points, badges } } });
    expect(wrapper.get("[data-testid=badge-first_lesson]").text()).toContain("First lesson");
    expect(wrapper.get("[data-testid=badge-weekly_top_10]").text()).toContain("Week of 7 Dec 2026");
  });

  it("states the daily cap without excluding quizzes", async () => {
    const wrapper = await mountSuspended(MyPoints, { props: { points } });
    expect(wrapper.text()).toContain("20 lessons a day");
    expect(wrapper.text()).not.toMatch(/except quiz|not quiz/i);
  });
});

describe("badges", () => {
  it("has a name and an icon for every badge id", () => {
    for (const id of BADGE_IDS) {
      expect(BADGE_INFO[id].label).not.toBe("");
      expect(BADGE_INFO[id].icon).toMatch(/^i-lucide-/);
    }
  });

  it("prints a week start as the same plain date in any time zone", () => {
    expect(formatWeekStart("2026-12-07")).toBe("7 Dec 2026");
    expect(formatWeekStart("2027-01-04")).toBe("4 Jan 2027");
  });
});
