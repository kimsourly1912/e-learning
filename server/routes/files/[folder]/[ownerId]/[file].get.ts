import { db } from "hub:db";
import { defineEventHandler, getRouterParam, setResponseHeaders } from "h3";
import { getActor } from "#server/auth/instance";
import { FILE_FOLDERS, findStoredFile } from "#server/features/courses";
import type { StoredFile } from "#server/features/courses";
import { fileAccess } from "#server/http/file-access";
import type { FileAccess } from "#server/http/file-access";
import { createBlobFileStore } from "#server/utils/blob-file-store";
import { logError } from "#server/utils/log";
import { sendApiError } from "#server/utils/send-api-error";

const files = createBlobFileStore();

// Uploaded course files from the private R2 bucket: /files/<folder>/<course or lesson id>/<file id>.<ext>.
// The cover of a published course is public (M6: catalog and course pages), and so is an image that a visible
// document lesson of a published course shows in its saved text (M16: public lesson pages). Such an image in an
// unpublished course is open to signed-in learners who started it (M8). Everything else (covers of drafts and unpublished courses, lesson PDFs, images the saved text doesn't
// show) is for the course's owner only (M27); learners get PDFs through document.download. A visitor or a learner gets
// 401/403 for a file they may not read and for a missing one, and an author who doesn't own the course gets 404 for
// both, so the route never tells whether a file exists (server/http/file-access.ts).
// The content type comes from the checked extension, never from stored metadata; the global security headers add
// nosniff and a `default-src 'none'` CSP, so a file can never run as a page.
// File names are new for every upload, so a stored file never changes. A public cover or lesson image may sit in
// shared caches for an hour (after an unpublish, a new cover or an edit that drops the image it can still show there
// that long). A private cover (a draft or an
// unpublished course) is only ever its owner's, so their browser keeps it a year. Lesson PDFs and images stay an
// hour: a learner who loses access to the course should lose the cached copy soon too.
interface FileCacheControlOptions {
  stored: StoredFile;
  folder: string | undefined;
}

function fileCacheControl(options: FileCacheControlOptions) {
  const { stored, folder } = options;
  if (stored.isPublic) return "public, max-age=3600";
  if (folder === FILE_FOLDERS.cover) return "private, max-age=31536000, immutable";
  return "private, max-age=3600";
}

export default defineEventHandler(async (event) => {
  try {
    const stored = await findStoredFile({
      db,
      folder: getRouterParam(event, "folder") ?? "",
      ownerId: getRouterParam(event, "ownerId") ?? "",
      fileName: getRouterParam(event, "file") ?? "",
    });

    let access: FileAccess = "allow";
    if (!stored?.isPublic) {
      const actor = await getActor(event);
      access = await fileAccess({ db, actor, stored });
      if (access === "unauthenticated") return sendApiError({
        event,
        status: 401,
        code: "UNAUTHENTICATED",
        message: "Sign in first",
      });
      if (access === "forbidden") return sendApiError({ event, status: 403, code: "FORBIDDEN", message: "Not allowed" });
    }

    // Another author's file falls through to the same 404 as a missing one.
    const object = stored && access === "allow" ? await files.get(stored.key) : null;
    if (!stored || !object) return sendApiError({ event, status: 404, code: "NOT_FOUND", message: "File not found" });

    setResponseHeaders(event, {
      "content-type": stored.kind.contentType,
      "content-length": object.size,
      "cache-control": fileCacheControl({ stored, folder: getRouterParam(event, "folder") }),
      "content-disposition": stored.kind.extension === "pdf" ? "attachment; filename=\"lesson.pdf\"" : "inline",
    });
    return object.stream();
  } catch (error) {
    logError({ message: "file read failed", error, fields: { requestId: event.context.requestId } });
    return sendApiError({ event, status: 500, code: "INTERNAL", message: "Internal error" });
  }
});
