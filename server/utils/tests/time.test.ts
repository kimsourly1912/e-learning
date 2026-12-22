import { describe, expect, it } from "vitest";
import { cambodiaLocalDate, cambodiaLongDate, cambodiaWeekStart } from "#server/utils/time";

const utc = (iso: string) => Date.parse(iso);

describe("cambodiaWeekStart", () => {
  // 2026-12-13 is a Sunday. Monday 2026-12-14 00:00 in Cambodia is Sunday 17:00 UTC.
  it("Sunday 16:59 UTC is still the old Cambodia week", () => {
    expect(cambodiaWeekStart(utc("2026-12-13T16:59:59.999Z"))).toBe("2026-12-07");
  });

  it("Sunday 17:00 UTC starts the new Cambodia week", () => {
    expect(cambodiaWeekStart(utc("2026-12-13T17:00:00.000Z"))).toBe("2026-12-14");
  });

  it("a Monday morning in Cambodia that is still Sunday in UTC", () => {
    expect(cambodiaWeekStart(utc("2026-12-13T20:00:00Z"))).toBe("2026-12-14");
  });

  it("the week holds across a month and year end", () => {
    // Thursday 2026-12-31 in Cambodia belongs to the week of Monday 2026-12-28.
    expect(cambodiaWeekStart(utc("2026-12-31T12:00:00Z"))).toBe("2026-12-28");
    // Friday 2027-01-01 07:00 Cambodia, same week.
    expect(cambodiaWeekStart(utc("2027-01-01T00:00:00Z"))).toBe("2026-12-28");
  });
});

describe("cambodiaLocalDate", () => {
  it("turns at 17:00 UTC", () => {
    expect(cambodiaLocalDate(utc("2026-12-11T16:59:59.999Z"))).toBe("2026-12-11");
    expect(cambodiaLocalDate(utc("2026-12-11T17:00:00.000Z"))).toBe("2026-12-12");
  });
});

describe("cambodiaLongDate", () => {
  it("writes the Cambodia date in words, across a year end", () => {
    expect(cambodiaLongDate(utc("2026-12-31T16:59:59.999Z"))).toBe("December 31, 2026");
    expect(cambodiaLongDate(utc("2026-12-31T17:00:00.000Z"))).toBe("January 1, 2027");
  });
});
