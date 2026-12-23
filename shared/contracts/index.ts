// The whole API contract, one entry per feature. Shared by the server router and the app client.
import { accountContract } from "./account";
import { adminContract } from "./admin";
import { apiKeyContract } from "./api-key";
import { authorApplicationContract, authorProfileContract } from "./author";
import { catalogContract } from "./catalog";
import { categoryContract } from "./category";
import { certificateContract } from "./certificate";
import { courseContract } from "./course";
import { courseReportContract } from "./course-report";
import { courseUpdateContract } from "./course-update";
import { deviceGrantContract } from "./device-grant";
import { examContract } from "./exam";
import { healthContract } from "./health";
import { leaderboardContract } from "./leaderboard";
import { lessonContract } from "./lesson";
import { meContract } from "./me";
import { profileContract } from "./profile";
import { documentContract, learnContract, progressContract } from "./progress";
import { questionContract } from "./question";
import { quizContract } from "./quiz";
import { reportContract } from "./report";
import { sectionContract } from "./section";
import { statsContract } from "./stats";

export const contract = {
  account: accountContract,
  admin: adminContract,
  apiKey: apiKeyContract,
  authorApplication: authorApplicationContract,
  authorProfile: authorProfileContract,
  catalog: catalogContract,
  category: categoryContract,
  certificate: certificateContract,
  course: courseContract,
  courseReport: courseReportContract,
  courseUpdate: courseUpdateContract,
  deviceGrant: deviceGrantContract,
  document: documentContract,
  exam: examContract,
  health: healthContract,
  leaderboard: leaderboardContract,
  learn: learnContract,
  lesson: lessonContract,
  me: meContract,
  profile: profileContract,
  progress: progressContract,
  question: questionContract,
  quiz: quizContract,
  report: reportContract,
  section: sectionContract,
  stats: statsContract,
};

export type { ProcedureMeta } from "./base";
