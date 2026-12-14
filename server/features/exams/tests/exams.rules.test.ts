import { describe, expect, it } from "vitest";
import { acceptsAnswers, certificatePlan, examDeadline, examStatus, nextTry, sectionScores, WAIT_MS } from "#server/features/exams/exams.rules";

const T = 1_796_000_000_000;

describe("examDeadline and acceptsAnswers", () => {
  it("gives one minute per question from the start", () => {
    expect(examDeadline({ startedAt: T, questionCount: 20 })).toBe(T + 20 * 60_000);
  });

  it("accepts answers until deadline + 30 seconds, and not a millisecond later", () => {
    const deadlineAt = T;
    expect(acceptsAnswers({ deadlineAt, now: T - 1 })).toBe(true);
    expect(acceptsAnswers({ deadlineAt, now: T + 30_000 })).toBe(true);
    expect(acceptsAnswers({ deadlineAt, now: T + 30_001 })).toBe(false);
  });
});

describe("nextTry", () => {
  const closed = (count: number, lastClosedAt = T) =>
    Array.from({ length: count }, (_, index) => ({ tryNumber: index + 1, closedAt: lastClosedAt - (count - 1 - index) * 1000 }));

  it("lets tries 1 to 3 start freely", () => {
    expect(nextTry({ closedTries: [], now: T })).toEqual({ tryNumber: 1, retryAt: null, triesLeftBeforeWait: 3 });
    expect(nextTry({ closedTries: closed(1), now: T })).toEqual({ tryNumber: 2, retryAt: null, triesLeftBeforeWait: 2 });
    expect(nextTry({ closedTries: closed(2), now: T })).toEqual({ tryNumber: 3, retryAt: null, triesLeftBeforeWait: 1 });
  });

  it("makes try 4 wait 24 hours after try 3 closed, and no longer", () => {
    expect(nextTry({ closedTries: closed(3), now: T + WAIT_MS - 1 })).toEqual({ tryNumber: 4, retryAt: T + WAIT_MS, triesLeftBeforeWait: 0 });
    expect(nextTry({ closedTries: closed(3), now: T + WAIT_MS })).toEqual({ tryNumber: 4, retryAt: null, triesLeftBeforeWait: 3 });
  });

  it("lets tries 5 and 6 start freely, and makes try 7 wait after try 6", () => {
    expect(nextTry({ closedTries: closed(4), now: T }).retryAt).toBeNull();
    expect(nextTry({ closedTries: closed(5), now: T }).retryAt).toBeNull();
    expect(nextTry({ closedTries: closed(6), now: T })).toEqual({ tryNumber: 7, retryAt: T + WAIT_MS, triesLeftBeforeWait: 0 });
  });

  it("counts from the last try, whatever order the rows come in", () => {
    expect(nextTry({ closedTries: [...closed(3)].reverse(), now: T }).retryAt).toBe(T + WAIT_MS);
  });
});

describe("sectionScores", () => {
  it("counts right answers and questions per section, in first-seen order", () => {
    expect(sectionScores([
      { sectionId: "b", correct: true },
      { sectionId: "a", correct: false },
      { sectionId: "b", correct: false },
      { sectionId: "a", correct: true },
      { sectionId: "a", correct: true },
    ])).toEqual([{ sectionId: "b", correct: 1, total: 2 }, { sectionId: "a", correct: 2, total: 3 }]);
    expect(sectionScores([])).toEqual([]);
  });
});

describe("certificatePlan", () => {
  it("issues only with a verified email and every lesson done", () => {
    expect(certificatePlan({ emailVerified: true, lessonsDone: true })).toBe("issue");
    expect(certificatePlan({ emailVerified: false, lessonsDone: true })).toBe("verify_email");
    expect(certificatePlan({ emailVerified: true, lessonsDone: false })).toBe("finish_lessons");
    expect(certificatePlan({ emailVerified: false, lessonsDone: false })).toBe("verify_email");
  });
});

describe("examStatus", () => {
  const failed = (tryNumber: number, closedAt = T) => ({ status: "failed" as const, tryNumber, closedAt, deadlineAt: closedAt });

  it("is locked while lessons are left, and ready once they are done with no try", () => {
    expect(examStatus({ tries: [], examUnlocked: false, now: T })).toBe("locked");
    expect(examStatus({ tries: [], examUnlocked: true, now: T })).toBe("ready");
  });

  it("is open while a try is open, also past its deadline (the exam page closes it)", () => {
    const open = { status: "open" as const, tryNumber: 1, closedAt: null, deadlineAt: T - 60 * 60_000 };
    expect(examStatus({ tries: [open], examUnlocked: true, now: T })).toBe("open");
  });

  it("is passed after a pass, even when lessons were added since", () => {
    const passed = { status: "passed" as const, tryNumber: 2, closedAt: T, deadlineAt: T };
    expect(examStatus({ tries: [failed(1), passed], examUnlocked: false, now: T })).toBe("passed");
  });

  it("waits 24 hours after the third failed try, then is ready", () => {
    const tries = [failed(1), failed(2), failed(3)];
    expect(examStatus({ tries, examUnlocked: true, now: T + WAIT_MS - 1 })).toBe("waiting");
    expect(examStatus({ tries, examUnlocked: true, now: T + WAIT_MS })).toBe("ready");
  });

  it("is locked, not waiting, when lessons were added after three failed tries", () => {
    expect(examStatus({ tries: [failed(1), failed(2), failed(3)], examUnlocked: false, now: T })).toBe("locked");
  });
});
