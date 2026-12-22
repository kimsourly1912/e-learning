import { describe, expect, it } from "vitest";
import { isOwnChange } from "~/features/authoring/utils/lesson-version";

describe("isOwnChange", () => {
  it("is true only for the version sent plus 1", () => {
    expect(isOwnChange({ sent: 3, answered: 4 })).toBe(true);
    expect(isOwnChange({ sent: 3, answered: 5 })).toBe(false);
    expect(isOwnChange({ sent: 3, answered: 3 })).toBe(false);
  });
});
