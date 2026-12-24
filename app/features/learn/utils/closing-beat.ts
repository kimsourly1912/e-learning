// A video's last heartbeat leaves as the learner moves to the next lesson, and may answer after that lesson's state
// did. It is kept here, in memory only, so the next page can ask its state again if the beat completed the video.

let closing: Promise<boolean> | null = null;

/** `beat` resolves true if it completed the video. */
export function keepClosingBeat(beat: Promise<boolean>) {
  closing = beat;
}

/** The kept beat, once: null when there is none. */
export function takeClosingBeat() {
  const beat = closing;
  closing = null;
  return beat;
}
