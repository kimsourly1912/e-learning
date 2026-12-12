// The whole API contract, one entry per feature. Shared by the server router and the app client.
import { catalogContract } from "./catalog";
import { categoryContract } from "./category";
import { certificateContract } from "./certificate";
import { courseContract } from "./course";
import { examContract } from "./exam";
import { healthContract } from "./health";
import { leaderboardContract } from "./leaderboard";
import { lessonContract } from "./lesson";
import { profileContract } from "./profile";
import { documentContract, learnContract, progressContract } from "./progress";
import { questionContract } from "./question";
import { quizContract } from "./quiz";
import { reportContract } from "./report";
import { sectionContract } from "./section";

export const contract = {
  catalog: catalogContract,
  category: categoryContract,
  certificate: certificateContract,
  course: courseContract,
  document: documentContract,
  exam: examContract,
  health: healthContract,
  leaderboard: leaderboardContract,
  learn: learnContract,
  lesson: lessonContract,
  profile: profileContract,
  progress: progressContract,
  question: questionContract,
  quiz: quizContract,
  report: reportContract,
  section: sectionContract,
};

export type { ProcedureMeta } from "./base";
