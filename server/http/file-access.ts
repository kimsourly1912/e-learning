import type { Actor } from "#server/auth/actor";
import { author } from "#server/auth/policies";
import type { StoredFile } from "#server/features/courses";
import { mayReadCourseFiles } from "#server/features/progress";
import type { Db } from "#server/utils/db";

export type FileAccess = "allow" | "unauthenticated" | "forbidden" | "not_found";

export interface FileAccessOptions {
  db: Db;
  actor: Actor;
  /** The file the URL names, or null when there is none. */
  stored: StoredFile | null;
}

/**
 * Who may read a stored course file (the /files route; M27, decision 0067): anyone for a public one, learners of the
 * course for an image its lesson shows, and the course's owner for the rest. Everyone else gets the answer a missing
 * file gives them: 401 for a visitor, 403 for a learner, 404 for another author.
 */
export async function fileAccess(options: FileAccessOptions): Promise<FileAccess> {
  const { db, actor, stored } = options;
  if (stored?.isPublic) return "allow";
  if (stored?.learnerCourse && await mayReadCourseFiles({ db, actor, course: stored.learnerCourse })) return "allow";
  const asAuthor = author(actor);
  if (asAuthor !== "allow") return asAuthor === "unauthenticated" ? "unauthenticated" : "forbidden";
  return actor.kind === "user" && stored?.courseOwnerId === actor.userId ? "allow" : "not_found";
}
