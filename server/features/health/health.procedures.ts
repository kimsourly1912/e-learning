import { os } from "#server/orpc/base";
import { checkHealth } from "./health.service";

// Policy: "health.check" (anyone), named in shared/contracts/health.ts.
export const healthProcedures = {
  check: os.health.check.handler(async ({ context }) => checkHealth({ db: context.db })),
};
