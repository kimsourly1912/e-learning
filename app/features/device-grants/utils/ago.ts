// How long ago the AI asked for its code, so an author notices a code that is older than what they just did. A code
// lives 10 minutes, so whole minutes are enough. A browser clock behind the server's reads as "just now".

export interface AgoOptions {
  /** UTC milliseconds. */
  at: number;
  now: number;
}

export function agoText(options: AgoOptions) {
  const { at, now } = options;
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
}
