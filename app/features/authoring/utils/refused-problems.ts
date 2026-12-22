import type { DocumentProblem } from "#shared/documents";

/** The problems a refused save lists (400 DOCUMENT_INVALID, `data.problems`), or an empty list for any other error. */
export function refusedProblems(error: unknown) {
  const problems = (error as { data?: { problems?: unknown } }).data?.problems;
  return Array.isArray(problems) ? (problems as DocumentProblem[]) : [];
}
