import { db } from "hub:db";
import { defineEventHandler, getRouterParam, setResponseHeaders } from "h3";
import { getActor } from "#server/auth/instance";
import { author } from "#server/auth/policies";
import { findStoredFile } from "#server/features/courses";
import { createBlobFileStore } from "#server/utils/blob-file-store";
import { logError } from "#server/utils/log";
import { sendApiError } from "#server/utils/send-api-error";

const files = createBlobFileStore();

// Uploaded course files from the private R2 bucket: /files/<folder>/<course or lesson id>/<file id>.<ext>.
// The cover of a published course is public (M6: catalog and course pages). Everything else (covers of drafts and
// unpublished courses, lesson PDFs and document images) is the author's only, until M8 opens lesson files to
// learners. A non-public file and a missing one both answer 401/403 to anyone but the author, so the route never
// tells a stranger whether a file exists.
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
      const access = author(await getActor(event));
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
