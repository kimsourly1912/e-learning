import { describe, expect, it } from "vitest";
import { randomInt, shuffled } from "#server/utils/random";

describe("randomInt", () => {
  it("stays in range and reaches every value", () => {
    const seen = new Set<number>();
    for (let index = 0; index < 500; index += 1) {
      const value = randomInt(5);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(5);
      seen.add(value);
    }
    expect(seen.size).toBe(5);
    expect(randomInt(1)).toBe(0);
  });

  it("refuses a bad bound", () => {
    for (const bad of [0, -1, 1.5, 2 ** 33]) expect(() => randomInt(bad)).toThrow();
  });
});

describe("shuffled", () => {
  it("returns the same items without changing the input, in more than one order", () => {
    const input = [1, 2, 3, 4];
    const orders = new Set<string>();
    for (let index = 0; index < 200; index += 1) {
      const result = shuffled(input);
      expect([...result].sort()).toEqual(input);
      orders.add(result.join(","));
    }
    expect(input).toEqual([1, 2, 3, 4]);
    expect(orders.size).toBeGreaterThan(1);
  });
});
