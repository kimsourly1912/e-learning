// Every table, for code outside NuxtHub (server tests, tooling, Better Auth's adapter). NuxtHub globs this
// folder on its own.
// Decision 0010: a repository imports only its own feature's file, never this index.
export * from "./audit";
export * from "./auth";
export * from "./authors";
export * from "./courses";
export * from "./device-grants";
export * from "./jobs";
export * from "./outbox";
export * from "./points";
export * from "./profiles";
export * from "./progress";
export * from "./exams";
export * from "./certificates";
export * from "./reports";
