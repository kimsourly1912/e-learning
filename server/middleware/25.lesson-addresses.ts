import { db } from "hub:db";
import { defineEventHandler, sendRedirect, setResponseHeader } from "h3";
import { findLessonRedirect } from "#server/features/courses";
import { logError } from "#server/utils/log";
import { isPublicLessonPage } from "#shared/utils/lesson-pages";

// Lesson address redirects (M16), sent before any page renders:
// - /learn/<course>/<lesson id> of a document in a published course: 301 to /courses/<course>/<lesson slug>.
// - /courses/<course>/<lesson slug> of a video or quiz lesson: 302 to /learn/<course>/<lesson id>, so a player lesson
//   never renders as an ad page (decision 0037).
// Both are full page loads by nature, which the ad and player CSPs need. Anything else, and any failure of the lookup
// (logged), goes on to the page, which shows its own 404 or the player. The service sets each redirect's cache time
// (a 301 is kept an hour at most).

const PLAYER_PREFIX = "/learn/";

export default defineEventHandler(async (event) => {
  if (event.method !== "GET" && event.method !== "HEAD") return;
  const path = event.path;
  if (!path.startsWith(PLAYER_PREFIX) && !isPublicLessonPage(path)) return;
  try {
    const redirect = await findLessonRedirect({ db, path });
    if (!redirect) return;
    setResponseHeader(event, "cache-control", redirect.cacheControl);
    return sendRedirect(event, redirect.location, redirect.status);
  } catch (error) {
    logError("lesson address lookup failed", error, { requestId: event.context.requestId });
  }
});
