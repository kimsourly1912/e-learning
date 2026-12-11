import { describe, expect, it } from "vitest";
import { isAllowedOrigin } from "#server/utils/origin";

const host = "staging.learn.angder.app";

describe("isAllowedOrigin", () => {
  it("lets reads through from anywhere", () => {
    expect(isAllowedOrigin({ method: "GET", origin: "https://evil.example", host })).toBe(true);
    expect(isAllowedOrigin({ method: "HEAD", origin: undefined, host })).toBe(true);
  });

  it("allows a write from the same host", () => {
    expect(isAllowedOrigin({ method: "POST", origin: `https://${host}`, host })).toBe(true);
    expect(isAllowedOrigin({ method: "post", origin: "http://localhost:8787", host: "localhost:8787" })).toBe(true);
  });

  it("refuses a write from another site", () => {
    expect(isAllowedOrigin({ method: "POST", origin: "https://evil.example", host })).toBe(false);
    expect(isAllowedOrigin({ method: "DELETE", origin: "https://learn.angder.app", host })).toBe(false);
    // A look-alike suffix is still another host.
    expect(isAllowedOrigin({ method: "PUT", origin: `https://${host}.evil.example`, host })).toBe(false);
  });

  it("refuses a write with no origin, a null origin or a broken one", () => {
    expect(isAllowedOrigin({ method: "POST", origin: undefined, host })).toBe(false);
    expect(isAllowedOrigin({ method: "PATCH", origin: "null", host })).toBe(false);
    expect(isAllowedOrigin({ method: "POST", origin: "not a url", host })).toBe(false);
  });
});
