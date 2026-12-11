import { db } from "hub:db";
import { defineEventHandler, getRouterParam, setResponseHeaders } from "h3";
import { getActor } from "#server/auth/instance";
import { author } from "#server/auth/policies";
import { findStoredFile } from "#server/features/courses";
import { mayReadCourseFiles } from "#server/features/progress";
import { createBlobFileStore } from "#server/utils/blob-file-store";
import { logError } from "#server/utils/log";
import { sendApiError } from "#server/utils/send-api-error";

const files = createBlobFileStore();

// Uploaded course files from the private R2 bucket: /files/<folder>/<course or lesson id>/<file id>.<ext>.
// The cover of a published course is public (M6: catalog and course pages). An image that a visible document lesson
// shows in its saved text is open to signed-in learners who may open that course (M8: published, or unpublished and
// started). Everything else (covers of drafts and unpublished courses, lesson PDFs, images the saved text doesn't
// show) is the author's only; learners get PDFs through document.download. A file someone may not read and a missing
// one both answer 401/403, so the route never tells a stranger whether a file exists.
// The content type comes from the checked extension, never from stored metadata; the global security headers add
// nosniff and a `default-src 'none'` CSP, so a file can never run as a page.
export default defineEventHandler(async (event) => {
  try {
    const stored = await findStoredFile({
      db,
      folder: getRouterParam(event, "folder") ?? "",
      ownerId: getRouterParam(event, "ownerId") ?? "",
      fileName: getRouterParam(event, "file") ?? "",
    });

    if (!stored?.isPublic) {
      const actor = await getActor(event);
      const asLearner = stored?.learnerCourse ? await mayReadCourseFiles({ db, actor, course: stored.learnerCourse }) : false;
      const access = asLearner ? "allow" : author(actor);
      if (access === "unauthenticated") return sendApiError(event, { status: 401, code: "UNAUTHENTICATED", message: "Sign in first" });
      if (access !== "allow") return sendApiError(event, { status: 403, code: "FORBIDDEN", message: "Not allowed" });
    }

    const object = stored ? await files.get(stored.key) : null;
    if (!stored || !object) return sendApiError(event, { status: 404, code: "NOT_FOUND", message: "File not found" });

    setResponseHeaders(event, {
      "content-type": stored.kind.contentType,
      "content-length": object.size,
      // File names are new for every upload, so a stored file never changes. A public cover may sit in shared
      // caches for an hour (after an unpublish or a new cover it can still show there that long); anything else
      // only in this browser.
      "cache-control": stored.isPublic ? "public, max-age=3600" : "private, max-age=3600",
      "content-disposition": stored.kind.extension === "pdf" ? "attachment; filename=\"lesson.pdf\"" : "inline",
    });
    return object.stream();
  } catch (error) {
    logError("file read failed", error, { requestId: event.context.requestId });
    return sendApiError(event, { status: 500, code: "INTERNAL", message: "Internal error" });
  }
});
