import { describe, expect, it } from "vitest";
import { newCertificateId, newId, toBase62 } from "#server/utils/ids";

describe("newId", () => {
  it("is a UUID v7", () => {
    expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("sorts by creation time", () => {
    const first = newId();
    const second = newId();
    expect(first < second).toBe(true);
  });
});

describe("newCertificateId", () => {
  it("is 22 base62 characters", () => {
    expect(newCertificateId()).toMatch(/^[0-9A-Za-z]{22}$/);
  });

  it("is random, not time-ordered", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newCertificateId()));
    expect(ids.size).toBe(1000);
  });

  it("encodes the full 128-bit range in 22 characters", () => {
    expect(toBase62({ bytes: new Uint8Array(16), length: 22 })).toBe("0".repeat(22));
    expect(toBase62({ bytes: new Uint8Array(16).fill(255), length: 22 })).toBe("7n42DGM5Tflk9n8mt7Fhc7");
    expect(toBase62({ bytes: new Uint8Array(16).fill(255), length: 22 })).toHaveLength(22);
  });
});
