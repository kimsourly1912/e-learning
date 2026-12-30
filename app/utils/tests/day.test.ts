import { describe, expect, it } from "vitest";
import { formatDay, formatDayTime, formatDayTimeSeconds } from "~/utils/day";

describe("dates in the app", () => {
  it.each([
    // Cambodia is UTC+7.
    ["afternoon", Date.UTC(2026, 11, 30, 7, 38), "30 Dec 2026, 2:38 PM"],
    ["morning", Date.UTC(2026, 11, 30, 2, 5), "30 Dec 2026, 9:05 AM"],
    ["noon", Date.UTC(2026, 11, 30, 5, 0), "30 Dec 2026, 12:00 PM"],
    ["midnight, already the next year", Date.UTC(2026, 11, 31, 17, 0), "1 Jan 2027, 12:00 AM"],
  ])("prints a time with AM or PM: %s", (_name, at, text) => {
    expect(formatDayTime(at)).toBe(text);
  });

  it("adds the seconds for the audit log", () => {
    expect(formatDayTimeSeconds(Date.UTC(2026, 11, 30, 7, 38, 5))).toBe("30 Dec 2026, 2:38:05 PM");
  });

  it("prints a day in Cambodia time", () => {
    expect(formatDay(Date.UTC(2026, 11, 31, 17, 0))).toBe("1 Jan 2027");
  });
});
