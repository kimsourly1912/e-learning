import { describe, expect, it } from "vitest";
import { certificateIdFromInput, verifyPath } from "~/features/certificates/utils/certificate-link";

const ID = "7GqLx2VbN9pRtY4kWm3sZa";

describe("certificateIdFromInput", () => {
  it("reads the id from a verify link, with or without a trailing slash, query or fragment", () => {
    expect(certificateIdFromInput(`https://learn.angder.app/verify/${ID}`)).toBe(ID);
    expect(certificateIdFromInput(`  https://staging.learn.angder.app/verify/${ID}/  `)).toBe(ID);
    expect(certificateIdFromInput(`http://127.0.0.1:8787/verify/${ID}?utm=x#top`)).toBe(ID);
  });

  it("takes a bare id", () => {
    expect(certificateIdFromInput(ID)).toBe(ID);
    expect(certificateIdFromInput(`\n${ID} `)).toBe(ID);
  });

  it("refuses anything else, so a wrong paste never reaches the server as an id", () => {
    for (const input of [
      "",
      "   ",
      "https://learn.angder.app/courses/intro",
      `https://learn.angder.app/verify/${ID}/extra`,
      "https://learn.angder.app/verify/",
      `javascript:alert(1)//verify/${ID}`,
      `ftp://learn.angder.app/verify/${ID}`,
      "two words",
      "a".repeat(65),
      `https://learn.angder.app/verify/${"a".repeat(65)}`,
      "https://learn.angder.app/verify/%E0%A4%A",
      "https://learn.angder.app/verify/a%2Fb",
    ]) {
      expect(certificateIdFromInput(input), input).toBeNull();
    }
  });
});

describe("verifyPath", () => {
  it("is the verify page of the id", () => {
    expect(verifyPath(ID)).toBe(`/verify/${ID}`);
  });
});
