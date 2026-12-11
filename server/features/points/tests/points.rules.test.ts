import { describe, expect, it } from "vitest";
import { awardDates, POINT_VALUES } from "#server/features/points/points.rules";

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
