import { describe, expect, it } from "vitest";
import { passRatePercent } from "#server/features/stats/stats.rules";

describe("passRatePercent", () => {
  it("is passed out of closed tries as a whole percent", () => {
    expect(passRatePercent(1, 2)).toBe(50);
    expect(passRatePercent(2, 3)).toBe(67);
    expect(passRatePercent(3, 3)).toBe(100);
    expect(passRatePercent(0, 4)).toBe(0);
  });

  it("is null when no try has closed", () => {
    expect(passRatePercent(0, 0)).toBeNull();
  });
});
