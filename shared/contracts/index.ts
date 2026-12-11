// The whole API contract, one entry per feature. Shared by the server router and the app client.
import { healthContract } from "./health";
import { profileContract } from "./profile";

export const contract = {
  health: healthContract,
  profile: profileContract,
};

export type { ProcedureMeta } from "./base";
