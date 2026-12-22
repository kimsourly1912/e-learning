import { afterEach, describe, expect, it, vi } from "vitest";
import type { QuizAnswer } from "#shared/contracts/quiz";
import { createExamSaver } from "~/features/learn/utils/exam-saves";
import type { PositionAnswer } from "~/features/learn/utils/exam-saves";

const A: QuizAnswer = { type: "true_false", value: true };
const B: QuizAnswer = { type: "true_false", value: false };
const CLOSED = new Error("EXAM_TRY_CLOSED");

/** A server whose saves can be made to fail; it records the answers it holds. */
function fakeServer() {
  const held = new Map<number, QuizAnswer | null>();
  let offline = false;
  const send = vi.fn(async ({ position, answer }: PositionAnswer) => {
    if (offline) throw new Error("network");
    held.set(position, answer);
  });
  return { held, send, goOffline: () => (offline = true), goOnline: () => (offline = false) };
}

const RATE_LIMITED = new Error("RATE_LIMITED");
const savers: { stop: () => void }[] = [];

interface SaverForOptions {
  server: ReturnType<typeof fakeServer>;
  saved?: PositionAnswer[];
}

function saverFor(options: SaverForOptions) {
  const { server, saved = [{ position: 1, answer: null }, { position: 2, answer: null }] } = options;
  const onClosed = vi.fn();
  const saver = createExamSaver({
    saved,
    send: server.send,
    isClosedError: (error) => error === CLOSED,
    isRateLimitError: (error) => error === RATE_LIMITED,
    onClosed,
  });
  savers.push(saver);
  return { saver, onClosed };
}

// A failed save leaves a retry timer: stop them so no test leaks one into the next.
afterEach(() => {
  for (const saver of savers.splice(0)) saver.stop();
  vi.useRealTimers();
});

describe("exam answer saves", () => {
  it("a failed save is counted and sent again by flush, so the server holds it before the try is sent", async () => {
    const server = fakeServer();
    const { saver } = saverFor({ server });
    server.goOffline();
    await saver.save({ position: 1, answer: A });
    expect(saver.failedCount.value).toBe(1);

    server.goOnline();
    // Another question saves fine: the failed one still counts.
    await saver.save({ position: 2, answer: B });
    expect(saver.failedCount.value).toBe(1);

    const result = await saver.flush([{ position: 1, answer: A }, { position: 2, answer: B }]);
    expect(result).toEqual({ unsaved: 0, closed: false });
    expect(server.held.get(1)).toEqual(A);
    expect(saver.failedCount.value).toBe(0);
  });

  it("flush says how many answers are still unsaved when the connection is still down", async () => {
    const server = fakeServer();
    const { saver } = saverFor({ server });
    server.goOffline();
    await saver.save({ position: 1, answer: A });
    const result = await saver.flush([{ position: 1, answer: A }, { position: 2, answer: B }]);
    expect(result).toEqual({ unsaved: 2, closed: false });
  });

  it("flush sends a change that was never saved (a typed answer still waiting) and skips what the server holds", async () => {
    const server = fakeServer();
    const { saver } = saverFor({ server, saved: [{ position: 1, answer: A }, { position: 2, answer: null }] });
    const result = await saver.flush([{ position: 1, answer: A }, { position: 2, answer: B }]);
    expect(result.unsaved).toBe(0);
    expect(server.send).toHaveBeenCalledTimes(1);
    expect(server.send).toHaveBeenCalledWith({ position: 2, answer: B });
  });

  it("the last change of a question wins", async () => {
    const server = fakeServer();
    const { saver } = saverFor({ server });
    void saver.save({ position: 1, answer: A });
    await saver.save({ position: 1, answer: B });
    expect(server.held.get(1)).toEqual(B);
  });

  it("a closed try stops saving and reports once", async () => {
    const server = fakeServer();
    server.send.mockRejectedValue(CLOSED);
    const { saver, onClosed } = saverFor({ server });
    await saver.save({ position: 1, answer: A });
    const result = await saver.flush([{ position: 1, answer: A }, { position: 2, answer: B }]);
    expect(result.closed).toBe(true);
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(saver.failedCount.value).toBe(0);
  });
});

describe("background retries of failed saves (owner's decision, Dec 12)", () => {
  it("a failed save is sent again every few seconds on its own, without a change or a submit", async () => {
    vi.useFakeTimers();
    const server = fakeServer();
    const { saver } = saverFor({ server });
    server.goOffline();
    await saver.save({ position: 1, answer: A });
    expect(saver.failedCount.value).toBe(1);

    // Still offline: it keeps trying and stays failed.
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.send).toHaveBeenCalledTimes(2);
    expect(saver.failedCount.value).toBe(1);

    server.goOnline();
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.held.get(1)).toEqual(A);
    expect(saver.failedCount.value).toBe(0);

    // Nothing is left to retry.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(server.send).toHaveBeenCalledTimes(3);
  });

  it("retries the answer the learner has now, not the one that failed", async () => {
    vi.useFakeTimers();
    const server = fakeServer();
    const { saver } = saverFor({ server });
    server.goOffline();
    await saver.save({ position: 1, answer: A });
    server.goOnline();
    // The learner changes it; that save succeeds at once and the old failure has nothing left to send.
    await saver.save({ position: 1, answer: B });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.held.get(1)).toEqual(B);
    expect(server.send).toHaveBeenCalledTimes(2);
  });

  it("waits a minute after the server's rate limit, so a limited learner isn't kept limited", async () => {
    vi.useFakeTimers();
    const server = fakeServer();
    const { saver } = saverFor({ server });
    server.send.mockRejectedValueOnce(RATE_LIMITED);
    await saver.save({ position: 1, answer: A });
    expect(saver.failedCount.value).toBe(1);

    await vi.advanceTimersByTimeAsync(59_000);
    expect(server.send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.held.get(1)).toEqual(A);
    expect(saver.failedCount.value).toBe(0);
  });

  it("stop() ends the retries (the page is leaving)", async () => {
    vi.useFakeTimers();
    const server = fakeServer();
    const { saver } = saverFor({ server });
    server.goOffline();
    await saver.save({ position: 1, answer: A });
    saver.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.send).toHaveBeenCalledTimes(1);
  });

  it("a closed try ends the retries too", async () => {
    vi.useFakeTimers();
    const server = fakeServer();
    const { saver, onClosed } = saverFor({ server });
    server.goOffline();
    await saver.save({ position: 1, answer: A });
    server.send.mockRejectedValueOnce(CLOSED);
    await vi.advanceTimersByTimeAsync(5000);
    expect(onClosed).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.send).toHaveBeenCalledTimes(2);
  });
});
