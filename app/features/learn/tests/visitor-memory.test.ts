import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { carryOverWatchedVideos } from "~/features/learn/utils/carryover";
import {
  closePrompt,
  forgetWatchedVideos,
  isPromptClosed,
  readWatchedVideos,
  rememberWatchedVideo,
} from "~/features/learn/utils/visitor-memory";

const carryover = vi.fn();
vi.mock("~/utils/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/rpc")>()),
  useRpc: () => ({ progress: { carryover } }),
}));

const LESSON_A = "0190a1b2-0000-7000-8000-00000000000a";
const LESSON_B = "0190a1b2-0000-7000-8000-00000000000b";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  carryover.mockReset();
});

describe("visitor memory", () => {
  it("remembers watched videos with their course, and forgets some or all", () => {
    rememberWatchedVideo({ lessonId: LESSON_A, courseId: "sql-basics" });
    rememberWatchedVideo({ lessonId: LESSON_B, courseId: "sql-basics" });
    expect(readWatchedVideos()).toEqual({ [LESSON_A]: "sql-basics", [LESSON_B]: "sql-basics" });
    forgetWatchedVideos([LESSON_A]);
    expect(readWatchedVideos()).toEqual({ [LESSON_B]: "sql-basics" });
    forgetWatchedVideos();
    expect(localStorage.getItem("elearning:watched-videos:v1")).toBeNull();
  });

  it("drops the key once the last lesson is forgotten", () => {
    rememberWatchedVideo({ lessonId: LESSON_A, courseId: "sql-basics" });
    forgetWatchedVideos([LESSON_A]);
    expect(localStorage.getItem("elearning:watched-videos:v1")).toBeNull();
  });

  it("keeps only well-formed entries from whatever the storage holds", () => {
    localStorage.setItem("elearning:watched-videos:v1", JSON.stringify({ [LESSON_A]: "ok", "not-an-id": "x", [LESSON_B]: 3 }));
    expect(readWatchedVideos()).toEqual({ [LESSON_A]: "ok" });
    localStorage.setItem("elearning:watched-videos:v1", "{broken");
    expect(readWatchedVideos()).toEqual({});
  });

  it("keeps a closed prompt closed on that page only", () => {
    closePrompt("/learn/sql-basics/a");
    expect(isPromptClosed("/learn/sql-basics/a")).toBe(true);
    expect(isPromptClosed("/learn/sql-basics/b")).toBe(false);
  });
});

describe("carryOverWatchedVideos", () => {
  it("sends nothing when nothing was watched", async () => {
    expect(await carryOverWatchedVideos()).toBe(0);
    expect(carryover).not.toHaveBeenCalled();
  });

  it("sends the list once and clears it", async () => {
    rememberWatchedVideo({ lessonId: LESSON_A, courseId: "sql-basics" });
    carryover.mockResolvedValue({ carriedOver: 1 });
    expect(await carryOverWatchedVideos()).toBe(1);
    expect(carryover).toHaveBeenCalledWith({ lessonIds: [LESSON_A] });
    expect(readWatchedVideos()).toEqual({});
  });

  it("keeps the list after a network or sign-in error, so the next page tries again", async () => {
    rememberWatchedVideo({ lessonId: LESSON_A, courseId: "sql-basics" });
    carryover.mockRejectedValue(new ORPCError("UNAUTHENTICATED", { status: 401 }));
    expect(await carryOverWatchedVideos()).toBe(0);
    expect(readWatchedVideos()).toEqual({ [LESSON_A]: "sql-basics" });
  });

  it("drops a list the server refuses as invalid, so it isn't sent forever", async () => {
    rememberWatchedVideo({ lessonId: LESSON_A, courseId: "sql-basics" });
    carryover.mockRejectedValue(new ORPCError("VALIDATION_FAILED", { status: 400 }));
    expect(await carryOverWatchedVideos()).toBe(0);
    expect(readWatchedVideos()).toEqual({});
  });
});
