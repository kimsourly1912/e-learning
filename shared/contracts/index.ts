// The whole API contract, one entry per feature. Shared by the server router and the app client.
import { categoryContract } from "./category";
import { courseContract } from "./course";
import { healthContract } from "./health";
import { lessonContract } from "./lesson";
import { profileContract } from "./profile";
import { sectionContract } from "./section";

export const contract = {
  category: categoryContract,
  course: courseContract,
  health: healthContract,
  lesson: lessonContract,
  profile: profileContract,
  section: sectionContract,
};

export type { ProcedureMeta } from "./base";
