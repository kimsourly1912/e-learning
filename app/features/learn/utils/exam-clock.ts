// The exam countdown, kept apart from the page so it can be tested without a browser. The deadline is server time;
// the device clock may be wrong, so the page measures how far it is from the server's clock (serverNow, sent with
// every exam view) and counts down on server time. The server closes the try anyway; this only shows the time.

interface ClockOffsetOptions {
  serverNow: number;
  deviceNow: number;
}

/** Server time minus device time, measured when a view arrives. */
export function clockOffset(options: ClockOffsetOptions) {
  const { serverNow, deviceNow } = options;
  return serverNow - deviceNow;
}

export interface SecondsLeftOptions {
  deadlineAt: number;
  offset: number;
  deviceNow: number;
}

/** Whole seconds left before the deadline, never below 0. */
export function secondsLeft(options: SecondsLeftOptions) {
  const { deadlineAt, offset, deviceNow } = options;
  return Math.max(0, Math.ceil((deadlineAt - (deviceNow + offset)) / 1000));
}

/** "m:ss", or "h:mm:ss" from one hour up. */
export function formatClock(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}
