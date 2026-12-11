import {
  catalogProcedures,
  categoryProcedures,
  courseProcedures,
  lessonProcedures,
  questionProcedures,
  sectionProcedures,
} from "#server/features/courses/courses.procedures";
import { healthProcedures } from "#server/features/health/health.procedures";
import { profileProcedures } from "#server/features/profiles/profiles.procedures";
import { os } from "./base";

/** Every procedure, one entry per feature. The type check fails if a contract procedure is missing. */
export const router = os.router({
  catalog: catalogProcedures,
  category: categoryProcedures,
  course: courseProcedures,
  health: healthProcedures,
  lesson: lessonProcedures,
  profile: profileProcedures,
  question: questionProcedures,
  section: sectionProcedures,
});
