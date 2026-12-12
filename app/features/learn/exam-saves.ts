import { computed, ref } from "vue";
import type { QuizAnswer } from "#shared/contracts/quiz";

// Saving an exam try's answers (plan M10), kept apart from ExamTry.vue so it can be tested without a browser. Each
// question's saves run one after another, so the last change wins. A save that fails (a lost connection) is
// remembered: the page shows how many answers the server doesn't hold, and `flush` sends them again before the try
// is sent, so the server never grades a try that is missing an answer the learner gave without the page saying so.

export interface PositionAnswer {
  position: number;
  /** null clears the answer (a blank counts as wrong). */
  answer: QuizAnswer | null;
}

export interface ExamSaverOptions {
  /** The answers the server holds when the page opens. */
  saved: readonly PositionAnswer[];
  /** Saves one answer on the server. */
  send: (answer: PositionAnswer) => Promise<unknown>;
  /** True when the error means the try is closed on the server: saving stops and `onClosed` runs once. */
  isClosedError: (error: unknown) => boolean;
  onClosed: () => void;
}

export interface FlushResult {
  /** Answers the server still doesn't hold after trying again. */
  unsaved: number;
  /** The try is closed on the server; `onClosed` has run. */
  closed: boolean;
}

export function createExamSaver(options: ExamSaverOptions) {
  const { saved, send, isClosedError, onClosed } = options;
  /** The answer the server holds per position, as JSON. */
  const savedJson = new Map(saved.map(({ position, answer }) => [position, JSON.stringify(answer)]));
  /** The learner's latest answer per position, as JSON, once they changed it. */
  const latestJson = new Map<number, string>();
  const latestAnswer = new Map<number, QuizAnswer | null>();
  const sending = new Map<number, Promise<void>>();
  const failed = ref<number[]>([]);
  const savingCount = ref(0);
  let closed = false;

  function setFailed(position: number, isFailed: boolean) {
    const others = failed.value.filter((item) => item !== position);
    failed.value = isFailed ? [...others, position] : others;
  }

  function isUnsaved(position: number) {
    const latest = latestJson.get(position);
    return latest !== undefined && latest !== savedJson.get(position);
  }

  async function sendLatest(position: number) {
    if (closed || !isUnsaved(position)) {
      setFailed(position, false);
      return;
    }
    const json = latestJson.get(position) as string;
    const answer = latestAnswer.get(position) ?? null;
    savingCount.value += 1;
    try {
      await send({ position, answer });
      savedJson.set(position, json);
      setFailed(position, false);
    } catch (error) {
      if (isClosedError(error)) {
        if (!closed) {
          closed = true;
          onClosed();
        }
        return;
      }
      setFailed(position, true);
    } finally {
      savingCount.value -= 1;
    }
  }

  /** Saves one question's answer after any earlier save of it. */
  function save(item: PositionAnswer) {
    const { position, answer } = item;
    latestJson.set(position, JSON.stringify(answer));
    latestAnswer.set(position, answer);
    const before = sending.get(position) ?? Promise.resolve();
    const next = before.then(() => sendLatest(position));
    sending.set(position, next);
    return next;
  }

  /**
   * Before the try is sent: takes every question's current answer, sends each one the server doesn't hold (failed
   * saves included), and waits for all saves.
   */
  async function flush(current: readonly PositionAnswer[]): Promise<FlushResult> {
    for (const item of current) {
      const json = JSON.stringify(item.answer);
      const latest = latestJson.get(item.position);
      const held = savedJson.get(item.position) === json && (latest === undefined || latest === json);
      if (!held) void save(item);
    }
    await Promise.all([...sending.values()]);
    const unsaved = [...latestJson.keys()].filter((position) => isUnsaved(position)).length;
    return { unsaved, closed };
  }

  return {
    save,
    flush,
    savingCount,
    /** Answers whose last save failed and wasn't retried yet. */
    failedCount: computed(() => failed.value.length),
  };
}
