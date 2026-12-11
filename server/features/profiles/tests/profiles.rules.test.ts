import { describe, expect, it } from "vitest";
import {
  isNicknameBanned,
  NICKNAME_CHANGE_WAIT_MS,
  nextNicknameChangeAt,
  normalizeForBanCheck,
  startingNickname,
} from "#server/features/profiles/profiles.rules";

const NOW = Date.parse("2026-12-11T00:00:00Z");

describe("nextNicknameChangeAt", () => {
  it("the starting nickname may change at once", () => {
    expect(nextNicknameChangeAt({ changedAt: null, now: NOW })).toBeNull();
  });

  it("waits 30 days after a change, to the millisecond", () => {
    const changedAt = NOW - NICKNAME_CHANGE_WAIT_MS + 1;
    expect(nextNicknameChangeAt({ changedAt, now: NOW })).toBe(NOW + 1);
    expect(nextNicknameChangeAt({ changedAt: NOW - NICKNAME_CHANGE_WAIT_MS, now: NOW })).toBeNull();
  });
});

describe("isNicknameBanned", () => {
  it.each(["Dara", "Learner4821", "class_clown", "Cassie", "Passage", "Hancock"])("allows %s", (name) => {
    expect(isNicknameBanned(name)).toBe(false);
  });

  // Short banned words inside ordinary words and names (the "Scunthorpe problem").
  it.each(["therapist", "grapes", "Siriporn", "Yoshito", "mash_it", "Nazir", "Scunthorpe", "Swanky", "Admiral"])(
    "allows %s, which only contains a short banned word or reserved name",
    (name) => {
      expect(isNicknameBanned(name)).toBe(false);
    },
  );

  it.each(["fuckface", "my_b1tch", "Sh1t_head", "s_h_i_t", "Sh1t", "rape_x", "porn2024", "n4zi", "the_slut"])(
    "refuses %s",
    (name) => {
      expect(isNicknameBanned(name)).toBe(true);
    },
  );

  it.each(["admin", "Admin7", "4dmin", "m0d", "MODERATOR", "angder", "support_", "s_t_a_f_f"])("refuses the reserved name %s", (name) => {
    expect(isNicknameBanned(name)).toBe(true);
  });

  it("normalizes case, underscores and digit swaps", () => {
    expect(normalizeForBanCheck("Sh1T_0wl")).toBe("shitowl");
  });
});

describe("startingNickname", () => {
  it("is Learner plus the given number of digits, never starting with 0", () => {
    expect(startingNickname({ digits: 4, randomInt: () => 0 })).toBe("Learner1000");
    expect(startingNickname({ digits: 4, randomInt: (max) => max - 1 })).toBe("Learner9999");
    expect(startingNickname({ digits: 6, randomInt: () => 0 })).toBe("Learner100000");
  });

  it("fits the nickname rules", () => {
    for (let i = 0; i < 50; i += 1) expect(startingNickname({ digits: 8 })).toMatch(/^Learner[1-9]\d{7}$/);
  });
});
