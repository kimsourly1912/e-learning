// Lesson quiz rules shared by the app and the server (spec "Quizzes"). The server decides every grade; the app
// uses these for its labels and limits only.

/** A lesson quiz passes at 70% of its questions. Each question is all or nothing (owner's decision, Dec 11, M9). */
export const QUIZ_PASS_PERCENT = 70;

/** At most this many questions in one lesson quiz, so one submit always fits the request. */
export const QUIZ_QUESTIONS_MAX = 100;

/** A fill-in-the-blank answer the learner types is cut off at this length in the form, and refused above it. */
export const QUIZ_TYPED_ANSWER_MAX = 200;
