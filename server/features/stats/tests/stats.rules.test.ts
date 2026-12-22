import { describe, expect, it } from "vitest";
import { passRatePercent } from "#server/features/stats/stats.rules";

describe("passRatePercent", () => {
  it("is passed out of closed tries as a whole percent", () => {
    expect(passRatePercent({ passedTries: 1, closedTries: 2 })).toBe(50);
    expect(passRatePercent({ passedTries: 2, closedTries: 3 })).toBe(67);
    expect(passRatePercent({ passedTries: 3, closedTries: 3 })).toBe(100);
    expect(passRatePercent({ passedTries: 0, closedTries: 4 })).toBe(0);
  });

  it("is null when no try has closed", () => {
    expect(passRatePercent({ passedTries: 0, closedTries: 0 })).toBeNull();
  });
});
