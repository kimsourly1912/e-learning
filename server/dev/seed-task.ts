// Registered in nuxt.config.ts under $development only, outside server/tasks/, so no build contains it.
import { db } from "hub:db";
import { defineTask } from "nitropack/runtime";
import { seedDevData } from "./seed";

export default defineTask({
  meta: { name: "dev:seed", description: "Dev accounts and mock courses for the local database" },
  async run() {
    if (!import.meta.dev) throw new Error("The seed runs on the dev server only.");
    return { result: await seedDevData({ db, now: Date.now() }) };
  },
});
