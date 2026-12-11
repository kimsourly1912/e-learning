import { healthProcedures } from "#server/features/health/health.procedures";
import { os } from "./base";

/** Every procedure, one entry per feature. The type check fails if a contract procedure is missing. */
export const router = os.router({
  health: healthProcedures,
});
