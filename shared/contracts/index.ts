// The whole API contract, one entry per feature. Shared by the server router and the app client.
import { healthContract } from "./health";

export const contract = {
  health: healthContract,
};

export type { ProcedureMeta } from "./base";
