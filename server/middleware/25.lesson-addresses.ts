import { db } from "hub:db";
import { defineEventHandler, sendRedirect, setResponseHeader } from "h3";
import { logError } from "#server/utils/log";
import { isPlayerPage } from "#shared/utils/player-pages";

// Lesson address redirects (decision 0083), sent before any page renders: a lesson asked for at the address it doesn't
// live at now (/courses/<course id>/<lesson id> or /learn/<course id>/<lesson id>) goes to the one lessonHref gives.
// Every one is a 302 no cache keeps, with the query string: the right address changes with the course's status. Anything
// else, and any failure of the lookup (logged), goes on to the page, which shows its own 404 or the lesson.

export default defineEventHandler(async (event) => {
  if (event.method !== "GET" && event.method !== "HEAD") return;
  const path = event.path;
  if (!isPlayerPage(path)) return;
  try {
    // Loaded here, not at the top: middleware files run at every Worker start (0079).
    const { findLessonRedirect } = await import("#server/features/courses");
    const redirect = await findLessonRedirect({ db, path });
    if (!redirect) return;
    setResponseHeader(event, "cache-control", redirect.cacheControl);
    return sendRedirect(event, redirect.location, redirect.status);
  } catch (error) {
    logError({ message: "lesson address lookup failed", error, fields: { requestId: event.context.requestId } });
  }
});
