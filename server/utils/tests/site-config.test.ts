import { describe, expect, it } from "vitest";
import { adsenseClient, adsTxt, searchIndexingAllowed } from "#server/utils/site-config";

describe("searchIndexingAllowed", () => {
  it("is on only for true", () => {
    expect(searchIndexingAllowed(true)).toBe(true);
    expect(searchIndexingAllowed("true")).toBe(true);
    for (const value of [undefined, "", false, "false", "1", "TRUE", "yes", 1]) {
      expect(searchIndexingAllowed(value), String(value)).toBe(false);
    }
  });
});

describe("adsenseClient", () => {
  it("accepts a publisher id and nothing else", () => {
    expect(adsenseClient("ca-pub-1234567890123456")).toBe("ca-pub-1234567890123456");
    for (const value of [undefined, "", "pub-1234567890123456", "ca-pub-123", "ca-pub-1234567890123456 ", "ca-pub-12345678901234567", 7]) {
      expect(adsenseClient(value), String(value)).toBeUndefined();
    }
  });
});

describe("adsTxt", () => {
  it("names Google as the direct seller for the publisher", () => {
    expect(adsTxt("ca-pub-1234567890123456")).toBe("google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n");
  });
});
