import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { CATALOG_SEARCH_MAX, catalogSearchSchema, formatEstimatedTime } from "#shared/catalog";

describe("catalogSearchSchema", () => {
  it("allows 40 characters and refuses 41", () => {
    expect(CATALOG_SEARCH_MAX).toBe(40);
    expect(v.safeParse(catalogSearchSchema, "a".repeat(40)).success).toBe(true);
    expect(v.safeParse(catalogSearchSchema, "a".repeat(41)).success).toBe(false);
  });

  it("trims spaces at the ends before counting", () => {
    expect(v.parse(catalogSearchSchema, `  ${"a".repeat(40)}  `)).toBe("a".repeat(40));
  });
});

describe("formatEstimatedTime", () => {
  it("rounds up to whole minutes and shows hours past 60 minutes", () => {
    expect(formatEstimatedTime(0)).toBe("1 min");
    expect(formatEstimatedTime(61)).toBe("2 min");
    expect(formatEstimatedTime(3600)).toBe("1 h");
    expect(formatEstimatedTime(8100)).toBe("2 h 15 min");
  });
});
