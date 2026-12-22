export interface LessonAnswer {
  /** The version a call sent (expectedVersion). */
  sent: number;
  /** The version of the lesson in its answer. */
  answered: number;
}

/**
 * The answer holds this tab's change and nothing else. Every lesson write raises the version by exactly 1, and the
 * server reads the lesson again after its write: a higher version means another tab saved in between. The form never
 * read that work, so it must not take the version, or its next save would overwrite it with no 409.
 */
export function isOwnChange(answer: LessonAnswer) {
  const { sent, answered } = answer;
  return answered === sent + 1;
}
