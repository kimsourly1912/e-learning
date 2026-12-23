import { confirmActiveAuthorStatement, isActiveAuthor } from "#server/auth/account-rows";
import type { DeviceActor } from "#server/auth/actor";
import { importCourse, replaceCourseFromFile } from "#server/features/courses";
import type { Db } from "#server/utils/db";
import { isAppError, sharedError } from "#server/utils/errors";
import type { FileStore } from "#server/utils/file-store";
import { uploadTokenInvalidError } from "./device-grants.errors";
import { findUsableGrant, useGrantStatement } from "./device-grants.repository";

// The save an author allowed (M26, decision 0066): the app's own import or replace, as the approver, with the token used
// up in the same batch. So one token saves once, also when two uploads arrive together, and a refused file leaves it usable.

export interface UploadCourseOptions {
  db: Db;
  /** From deviceActor, already allowed by the route's policy. */
  actor: DeviceActor;
  files: FileStore;
  /** The course file (.zip). */
  bytes: Uint8Array;
  requestId: string;
  now: number;
  afterCommit: (outboxIds: string[]) => void;
}

/**
 * Saves the course as a new draft, or into the course the author picked, at the version they saw. Besides the import's
 * and replace's own errors: 401 UPLOAD_TOKEN_INVALID when the token was used meanwhile, 403 when its approver stopped
 * being an active author, was suspended or no longer owns the course.
 */
export async function uploadCourse(options: UploadCourseOptions) {
  const { actor, ...context } = options;
  const { db, now } = context;
  const { userId, grantId, target } = actor;
  const save = {
    ...context,
    actorId: userId,
    grantId,
    guards: [
      { statement: confirmActiveAuthorStatement({ db, userId }), expectRows: 1 },
      { statement: useGrantStatement({ db, id: grantId, now }), expectRows: 1 },
    ],
  };
  try {
    if (!target) return await importCourse(save);
    return await replaceCourseFromFile({ ...save, courseId: target.courseId, expectedVersion: target.version, expectedUpdateId: target.updateId });
  } catch (error) {
    // Reading a large file or many links takes time, so say what changed before what the save made of it.
    if (isAppError(error) && error.code === "COURSE_FILE_INVALID") throw error;
    if (!(await findUsableGrant({ db, id: grantId, now }))) throw uploadTokenInvalidError();
    if ((await isActiveAuthor({ db, userId })) !== true) throw sharedError({ code: "FORBIDDEN" });
    if (isAppError(error) && error.code === "COURSE_NOT_FOUND") throw sharedError({ code: "FORBIDDEN" });
    throw error;
  }
}
