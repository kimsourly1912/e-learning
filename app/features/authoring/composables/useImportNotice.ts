import type { CourseImportOutput } from "#shared/contracts/course";

/** The notes of the import that just made a draft, kept for the Outline page it opens. */
export interface PendingImportNotes {
  courseId: string;
  notes: CourseImportOutput["notes"];
  /** "Replace from course file" (M22) says "Replaced", an import says "Imported as a draft". */
  replaced?: boolean;
}

/**
 * Holds the notes between the dialog (author home) and the new draft's page. Not stored anywhere: a reload drops them,
 * and the Publishing panel still lists what blocks publishing.
 */
export function useImportNotes() {
  return useState<PendingImportNotes | null>("course-import-notes", () => null);
}
