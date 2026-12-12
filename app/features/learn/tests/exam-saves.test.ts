import { describe, expect, it, vi } from "vitest";
import type { QuizAnswer } from "#shared/contracts/quiz";
import { createExamSaver } from "~/features/learn/exam-saves";
import type { PositionAnswer } from "~/features/learn/exam-saves";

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

function saverFor(server: ReturnType<typeof fakeServer>, saved: PositionAnswer[] = [{ position: 1, answer: null }, { position: 2, answer: null }]) {
  const onClosed = vi.fn();
  const saver = createExamSaver({ saved, send: server.send, isClosedError: (error) => error === CLOSED, onClosed });
  return { saver, onClosed };
}

describe("exam answer saves", () => {
  it("a failed save is counted and sent again by flush, so the server holds it before the try is sent", async () => {
    const server = fakeServer();
    const { saver } = saverFor(server);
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
    const { saver } = saverFor(server);
    server.goOffline();
    await saver.save({ position: 1, answer: A });
    const result = await saver.flush([{ position: 1, answer: A }, { position: 2, answer: B }]);
    expect(result).toEqual({ unsaved: 2, closed: false });
  });

  it("flush sends a change that was never saved (a typed answer still waiting) and skips what the server holds", async () => {
    const server = fakeServer();
    const { saver } = saverFor(server, [{ position: 1, answer: A }, { position: 2, answer: null }]);
    const result = await saver.flush([{ position: 1, answer: A }, { position: 2, answer: B }]);
    expect(result.unsaved).toBe(0);
    expect(server.send).toHaveBeenCalledTimes(1);
    expect(server.send).toHaveBeenCalledWith({ position: 2, answer: B });
  });

  it("the last change of a question wins", async () => {
    const server = fakeServer();
    const { saver } = saverFor(server);
    void saver.save({ position: 1, answer: A });
    await saver.save({ position: 1, answer: B });
    expect(server.held.get(1)).toEqual(B);
  });

  it("a closed try stops saving and reports once", async () => {
    const server = fakeServer();
    server.send.mockRejectedValue(CLOSED);
    const { saver, onClosed } = saverFor(server);
    await saver.save({ position: 1, answer: A });
    const result = await saver.flush([{ position: 1, answer: A }, { position: 2, answer: B }]);
    expect(result.closed).toBe(true);
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(saver.failedCount.value).toBe(0);
  });
});
