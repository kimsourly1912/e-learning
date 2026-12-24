import { describe, expect, it } from "vitest";
import {
  BEAT_MARGIN_SECONDS,
  continueLessonId,
  creditBeat,
  isExamUnlocked,
  isVideoDone,
  mayRecordProgress,
  percentDone,
  playerAccess,
} from "#server/features/progress/progress.rules";

const T = 1_000_000;

describe("creditBeat", () => {
  // The lesson's first beat was 10 minutes ago, so the per-lesson cap doesn't bind unless a test moves it.
  const base = { storedPositionSeconds: 100, durationSeconds: 300, now: T + 20_000, firstBeatAt: T - 600_000 };

  it("credits the first beat only the margin", () => {
    const first = { ...base, storedPositionSeconds: 0, lastBeatAt: null, firstBeatAt: null };
    expect(creditBeat({ ...first, reportedPositionSeconds: 250 })).toBe(BEAT_MARGIN_SECONDS);
    expect(creditBeat({ ...first, reportedPositionSeconds: 3 })).toBe(3);
  });

  it("credits at most 2x the real time since the last beat plus the margin", () => {
    // 20 s elapsed: 100 + 40 + 5.
    expect(creditBeat({ ...base, lastBeatAt: T, reportedPositionSeconds: 290 })).toBe(145);
    // Normal playback is credited as reported.
    expect(creditBeat({ ...base, lastBeatAt: T, reportedPositionSeconds: 120 })).toBe(120);
  });

  it("adds the margin once per lesson: beats a fraction of a second apart can't add it up", () => {
    // The last beat was 0.2 s ago and the first 20 s ago: at most 2 x 20 + 5 = 45 in total, so nothing new here.
    expect(creditBeat({ ...base, firstBeatAt: T, lastBeatAt: T + 19_800, reportedPositionSeconds: 300 })).toBe(100);
    expect(creditBeat({ ...base, storedPositionSeconds: 42, firstBeatAt: T, lastBeatAt: T + 19_800, reportedPositionSeconds: 300 })).toBe(45);

    // A script beating every 200 ms for a minute gets no more than 2x that minute plus one margin.
    let stored = 0;
    let lastBeatAt: number | null = null;
    for (let at = T; at <= T + 60_000; at += 200) {
      const firstBeatAt = lastBeatAt === null ? null : T;
      stored = creditBeat({ storedPositionSeconds: stored, lastBeatAt, firstBeatAt, reportedPositionSeconds: 3_600, durationSeconds: 3_600, now: at });
      lastBeatAt = at;
    }
    expect(stored).toBe(60 * 2 + BEAT_MARGIN_SECONDS);
  });

  it("never goes back, never past the video's length, and ignores a clock that ran backwards", () => {
    expect(creditBeat({ ...base, lastBeatAt: T, reportedPositionSeconds: 10 })).toBe(100);
    expect(creditBeat({ ...base, storedPositionSeconds: 290, lastBeatAt: T, reportedPositionSeconds: 999 })).toBe(300);
    expect(creditBeat({ ...base, lastBeatAt: T + 60_000, reportedPositionSeconds: 200 })).toBe(100 + BEAT_MARGIN_SECONDS);
  });
});

describe("isVideoDone", () => {
  it("is true from 90% of the stored length", () => {
    expect(isVideoDone({ positionSeconds: 269, durationSeconds: 300 })).toBe(false);
    expect(isVideoDone({ positionSeconds: 270, durationSeconds: 300 })).toBe(true);
    expect(isVideoDone({ positionSeconds: 9, durationSeconds: 10 })).toBe(true);
    expect(isVideoDone({ positionSeconds: 8, durationSeconds: 10 })).toBe(false);
  });
});

describe("playerAccess", () => {
  const visitor = { actor: { kind: "visitor" }, isOwner: false } as const;
  const learner = { actor: { kind: "user" }, isOwner: false } as const;
  const owner = { actor: { kind: "user" }, isOwner: true } as const;

  it("opens a published course to everyone, as a visitor or a learner", () => {
    expect(playerAccess({ courseStatus: "published", ...visitor, started: false })).toBe("visitor");
    expect(playerAccess({ courseStatus: "published", ...learner, started: false })).toBe("learner");
  });

  it("opens an unpublished course only to learners who started it", () => {
    expect(playerAccess({ courseStatus: "unpublished", ...learner, started: true })).toBe("learner");
    expect(playerAccess({ courseStatus: "unpublished", ...learner, started: false })).toBeNull();
    expect(playerAccess({ courseStatus: "unpublished", ...visitor, started: false })).toBeNull();
  });

  it("never opens a draft to anyone but its owner, who previews it in every state", () => {
    expect(playerAccess({ courseStatus: "draft", ...learner, started: true })).toBeNull();
    expect(playerAccess({ courseStatus: "draft", ...visitor, started: false })).toBeNull();
    for (const courseStatus of ["draft", "published", "unpublished"] as const) {
      expect(playerAccess({ courseStatus, ...owner, started: false })).toBe("preview");
    }
  });

  it("lets progress be written for published courses and started unpublished ones", () => {
    expect(mayRecordProgress({ courseStatus: "published", started: false })).toBe(true);
    expect(mayRecordProgress({ courseStatus: "unpublished", started: true })).toBe(true);
    expect(mayRecordProgress({ courseStatus: "unpublished", started: false })).toBe(false);
    expect(mayRecordProgress({ courseStatus: "draft", started: true })).toBe(false);
  });
});

describe("percentDone", () => {
  it("rounds down, reaches 100 only when all are done, and is 0 for no lessons", () => {
    expect(percentDone({ completed: 1, total: 3 })).toBe(33);
    expect(percentDone({ completed: 2, total: 3 })).toBe(66);
    expect(percentDone({ completed: 3, total: 3 })).toBe(100);
    expect(percentDone({ completed: 0, total: 0 })).toBe(0);
  });

});

describe("continueLessonId", () => {
  const lessonIds = ["a", "b", "c", "d"];
  const next = (lastLessonId: string | null, ...done: string[]) =>
    continueLessonId({ lessonIds, completedIds: new Set(done), lastLessonId });

  it("stays on the last opened lesson while it is not done", () => {
    expect(next("c")).toBe("c");
  });

  it("goes to the next lesson not done after a finished last lesson", () => {
    expect(next("b", "b")).toBe("c");
    // Not back to "a", skipped earlier, while one is left further on.
    expect(next("b", "b", "c")).toBe("d");
  });

  it("wraps back to a skipped lesson once none is left further on", () => {
    expect(next("c", "a", "c", "d")).toBe("b");
    expect(next("d", "d")).toBe("a");
  });

  it("opens the first lesson not done when the last one was removed or there is none", () => {
    expect(next("removed", "a")).toBe("b");
    expect(next(null, "a")).toBe("b");
  });

  it("with everything done, stays on the last opened lesson, else opens the first", () => {
    expect(next("c", ...lessonIds)).toBe("c");
    expect(next("removed", ...lessonIds)).toBe("a");
    expect(next(null, ...lessonIds)).toBe("a");
  });

  it("is null for no visible lessons", () => {
    expect(continueLessonId({ lessonIds: [], completedIds: new Set(), lastLessonId: "a" })).toBeNull();
  });
});

describe("isExamUnlocked", () => {
  it("opens once every visible lesson is done", () => {
    expect(isExamUnlocked({ lessonCount: 3, completedCount: 2 })).toBe(false);
    expect(isExamUnlocked({ lessonCount: 3, completedCount: 3 })).toBe(true);
  });

  it("never opens for a course with no lessons", () => {
    expect(isExamUnlocked({ lessonCount: 0, completedCount: 0 })).toBe(false);
  });
});
