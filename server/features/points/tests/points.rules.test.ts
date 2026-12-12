import { describe, expect, it } from "vitest";
import { awardDates, isDailyCapped, msSinceWeekStart, POINT_VALUES } from "#server/features/points/points.rules";

describe("awardDates", () => {
  it("follows Cambodia time (UTC+7): 17:00 UTC starts the next day", () => {
    expect(awardDates(Date.parse("2026-12-10T16:59:59.999Z"))).toEqual({ today: "2026-12-10", yesterday: "2026-12-09", weekStart: "2026-12-07" });
    expect(awardDates(Date.parse("2026-12-10T17:00:00Z"))).toEqual({ today: "2026-12-11", yesterday: "2026-12-10", weekStart: "2026-12-07" });
  });

  it("starts the week on Monday 00:00 in Cambodia, and finds yesterday across a month and a year", () => {
    expect(awardDates(Date.parse("2026-12-13T17:00:00Z")).weekStart).toBe("2026-12-14");
    expect(awardDates(Date.parse("2026-12-31T17:30:00Z"))).toEqual({ today: "2027-01-01", yesterday: "2026-12-31", weekStart: "2026-12-28" });
  });
});

describe("POINT_VALUES", () => {
  it("are the agreed values (spec.md: 5, 20, 100, 5)", () => {
    expect(POINT_VALUES).toEqual({ lesson_done: 5, quiz_first_pass: 20, course_done: 100, streak_day: 5 });
  });
});

describe("msSinceWeekStart", () => {
  it("counts from Monday 00:00 Cambodia time (Sunday 17:00 UTC)", () => {
    expect(msSinceWeekStart(Date.parse("2026-12-13T17:00:00Z"))).toBe(0);
    expect(msSinceWeekStart(Date.parse("2026-12-13T17:04:59Z"))).toBe(299_000);
    // Sunday 16:59 UTC is still last week: almost seven days in.
    expect(msSinceWeekStart(Date.parse("2026-12-13T16:59:00Z"))).toBe(7 * 24 * 60 * 60 * 1000 - 60_000);
  });
});

describe("isDailyCapped", () => {
  it("caps finished lessons of every kind, quiz lessons included, but not finished courses", () => {
    expect(isDailyCapped("lesson_done")).toBe(true);
    expect(isDailyCapped("quiz_first_pass")).toBe(true);
    expect(isDailyCapped("course_done")).toBe(false);
  });
});
