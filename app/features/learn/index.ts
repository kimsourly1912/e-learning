// Public door of the app's learn feature: the course page's Get certificate panel, carrying over a visitor's watched
// videos after sign-in, and dropping quiz answers kept in memory when the account changes.
export { default as GetCertificate } from "./components/GetCertificate.vue";
export { carryOverWatchedVideos } from "./utils/carryover";
export { clearKeptQuizzes } from "./utils/quiz-memory";
