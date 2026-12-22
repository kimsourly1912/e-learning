import { describe, expect, it } from "vitest";
import { clientIpKey } from "#server/utils/client-ip";

describe("clientIpKey", () => {
  it("keeps an IPv4 address as it is", () => {
    expect(clientIpKey("203.0.113.5")).toBe("203.0.113.5");
    expect(clientIpKey(" 203.0.113.5 ")).toBe("203.0.113.5");
  });

  it("gives every address of one /64 the same key, and another /64 its own", () => {
    expect(clientIpKey("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(clientIpKey("2001:db8:1:2:ffff:abcd:1:9")).toBe("2001:db8:1:2::/64");
    expect(clientIpKey("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
  });

  it("gives short, long and capital spellings one key", () => {
    for (const address of ["2001:db8::1", "2001:0db8:0000:0000:0000:0000:0000:0001", "2001:DB8:0:0::1", "2001:db8::192.0.2.1"]) {
      expect(clientIpKey(address), address).toBe("2001:db8:0:0::/64");
    }
    expect(clientIpKey("::1")).toBe("0:0:0:0::/64");
  });

  it("counts an IPv4 address written as IPv6 as that IPv4", () => {
    for (const address of ["::ffff:203.0.113.5", "::FFFF:cb00:7105", "0:0:0:0:0:ffff:cb00:7105"]) expect(clientIpKey(address), address).toBe("203.0.113.5");
  });

  it("counts a missing or unreadable value as unknown", () => {
    for (const value of [undefined, null, "", "unknown", "203.0.113", "203.0.113.256", "1.2.3.4.", "1::2::3", "fe80::1%eth0", "2001:db8::1]/x", "abcd"]) {
      expect(clientIpKey(value), String(value)).toBe("unknown");
    }
  });
});
