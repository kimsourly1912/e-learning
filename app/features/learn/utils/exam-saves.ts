import { computed, ref } from "vue";
import type { QuizAnswer } from "#shared/contracts/quiz";

// Saving an exam try's answers (plan M10), kept apart from ExamTry.vue so it can be tested without a browser. Each
// question's saves run one after another, so the last change wins. A save that fails (a lost connection) is
// remembered: the page shows how many answers the server doesn't hold, and `flush` sends them again before the try
// is sent, so the server never grades a try that is missing an answer the learner gave without the page saying so.
// Failed saves also retry on their own in the background (owner's decision, Dec 12, 2026): every few seconds, and
// after a pause when the server says RATE_LIMITED (429, retry-after 60), so a limited learner isn't kept limited.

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
  /** True when the error is the server's rate limit (429): the next retry waits `rateLimitPauseMs`. */
  isRateLimitError?: (error: unknown) => boolean;
  /** Wait between background retries of failed saves. Default 5000. */
  retryEveryMs?: number;
  /** Wait before retrying after a rate limit. Default 60000 (the server's retry-after). */
  rateLimitPauseMs?: number;
}

export const RETRY_EVERY_MS = 5000;
export const RATE_LIMIT_PAUSE_MS = 60_000;

export interface FlushResult {
  /** Answers the server still doesn't hold after trying again. */
  unsaved: number;
  /** The try is closed on the server; `onClosed` has run. */
  closed: boolean;
}

export function createExamSaver(options: ExamSaverOptions) {
  const { saved, send, isClosedError, onClosed, isRateLimitError } = options;
  const retryEveryMs = options.retryEveryMs ?? RETRY_EVERY_MS;
  const rateLimitPauseMs = options.rateLimitPauseMs ?? RATE_LIMIT_PAUSE_MS;
  /** The answer the server holds per position, as JSON. */
  const savedJson = new Map(saved.map(({ position, answer }) => [position, JSON.stringify(answer)]));
  /** The learner's latest answer per position, as JSON, once they changed it. */
  const latestJson = new Map<number, string>();
  const latestAnswer = new Map<number, QuizAnswer | null>();
  const sending = new Map<number, Promise<void>>();
  const failed = ref<number[]>([]);
  const savingCount = ref(0);
  let closed = false;
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryAt = 0;

  interface SetFailedOptions {
    position: number;
    isFailed: boolean;
  }

  function setFailed(options: SetFailedOptions) {
    const { position, isFailed } = options;
    const others = failed.value.filter((item) => item !== position);
    failed.value = isFailed ? [...others, position] : others;
  }

  function isUnsaved(position: number) {
    const latest = latestJson.get(position);
    return latest !== undefined && latest !== savedJson.get(position);
  }

  /** Schedules the next background retry; an earlier request never shortens a pause already waiting. */
  function scheduleRetry(delayMs: number) {
    if (stopped || closed) return;
    const at = Date.now() + delayMs;
    if (retryTimer && retryAt >= at) return;
    clearTimeout(retryTimer);
    retryAt = at;
    retryTimer = setTimeout(retryFailed, delayMs);
  }

  function retryFailed() {
    retryTimer = undefined;
    if (stopped || closed) return;
    for (const position of failed.value) {
      const before = sending.get(position) ?? Promise.resolve();
      sending.set(position, before.then(() => sendLatest(position)));
    }
  }

  async function sendLatest(position: number) {
    if (closed || !isUnsaved(position)) {
      setFailed({ position, isFailed: false });
      return;
    }
    const json = latestJson.get(position) as string;
    const answer = latestAnswer.get(position) ?? null;
    savingCount.value += 1;
    try {
      await send({ position, answer });
      savedJson.set(position, json);
      setFailed({ position, isFailed: false });
    } catch (error) {
      if (isClosedError(error)) {
        if (!closed) {
          closed = true;
          onClosed();
        }
        return;
      }
      setFailed({ position, isFailed: true });
      scheduleRetry(isRateLimitError?.(error) ? rateLimitPauseMs : retryEveryMs);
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

  /** Stops the background retries (the page is leaving). */
  function stop() {
    stopped = true;
    clearTimeout(retryTimer);
    retryTimer = undefined;
  }

  return {
    save,
    flush,
    stop,
    savingCount,
    /** Answers whose last save failed and wasn't retried yet. */
    failedCount: computed(() => failed.value.length),
  };
}
