// What a visitor's browser remembers before they have an account (spec "Rules for visitor access"): the videos
// they watched, kept in localStorage only and never sent anywhere until they sign up or sign in (then carryover.ts
// sends them once and clears the list), and which sign-up prompts they closed on which page during this visit
// (sessionStorage, so a closed prompt stays closed on that page until the tab is closed).
// Nothing here is trusted by the server: watched videos carry over as done but pay no points.

const WATCHED_KEY = "elearning:watched-videos:v1";
const CLOSED_PROMPTS_KEY = "elearning:closed-prompts:v1";
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Keeps the list small; a visitor rarely watches more before signing up. */
const MAX_WATCHED = 500;

/** Watched video lesson ids, each with its course id (a course slug in lists saved before M20; only the key is read). */
export type WatchedVideos = Record<string, string>;

function readJson(storage: Storage, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function writeJson(storage: Storage, key: string, value: unknown) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a full storage: the visitor just isn't remembered.
  }
}

/** The watched list, keeping only well-formed entries (the browser's storage can hold anything). */
export function readWatchedVideos(): WatchedVideos {
  const value = readJson(localStorage, WATCHED_KEY);
  if (typeof value !== "object" || value === null) return {};
  const watched: WatchedVideos = {};
  for (const [lessonId, courseId] of Object.entries(value)) {
    if (ID_PATTERN.test(lessonId) && typeof courseId === "string") watched[lessonId] = courseId;
  }
  return watched;
}

export function rememberWatchedVideo(lessonId: string, courseId: string) {
  const watched = readWatchedVideos();
  if (watched[lessonId] === courseId || Object.keys(watched).length >= MAX_WATCHED) return;
  watched[lessonId] = courseId;
  writeJson(localStorage, WATCHED_KEY, watched);
}

/** Forgets these lessons (after they carried over), or the whole list. */
export function forgetWatchedVideos(lessonIds?: readonly string[]) {
  if (!lessonIds) {
    localStorage.removeItem(WATCHED_KEY);
    return;
  }
  const gone = new Set(lessonIds);
  const watched = Object.fromEntries(Object.entries(readWatchedVideos()).filter(([id]) => !gone.has(id)));
  if (Object.keys(watched).length === 0) localStorage.removeItem(WATCHED_KEY);
  else writeJson(localStorage, WATCHED_KEY, watched);
}

function closedPrompts(): string[] {
  const value = readJson(sessionStorage, CLOSED_PROMPTS_KEY);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** True if the visitor closed a sign-up prompt on this page during this visit. */
export function isPromptClosed(pagePath: string) {
  return closedPrompts().includes(pagePath);
}

export function closePrompt(pagePath: string) {
  const closed = closedPrompts();
  if (!closed.includes(pagePath)) writeJson(sessionStorage, CLOSED_PROMPTS_KEY, [...closed, pagePath].slice(-200));
}
