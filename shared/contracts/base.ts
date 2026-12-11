import { oc } from "@orpc/contract";

export interface ProcedureMeta {
  /**
   * The one access policy for this procedure, a name from server/auth/policies.ts.
   * Leaving it out makes the procedure refuse every call (default deny).
   */
  policy?: string;
}

/** Start every contract procedure from this, so each one can name its policy. */
export const contractBase = oc.$meta<ProcedureMeta>({});
