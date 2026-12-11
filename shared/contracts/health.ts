import * as v from "valibot";
import { contractBase } from "./base";

export const healthContract = {
  check: contractBase.meta({ policy: "health.check" }).output(v.object({ ok: v.literal(true) })),
};
