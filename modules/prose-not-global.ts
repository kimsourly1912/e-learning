import { defineNuxtModule } from "nuxt/kit";

// `ui.prose` makes Nuxt UI generate the prose themes (`#build/ui/prose/*`), but it also registers every prose
// component (about 60) globally. Document lessons (decision 0046) import the few they render by path
// (app/features/documents/utils/prose-components.ts), so this turns the global registration off: the renderer can only
// reach the components that map names, and the rest stay out of the bundle. Runs after @nuxt/ui, which adds the folder.
export default defineNuxtModule({
  meta: { name: "prose-not-global" },
  setup(_options, nuxt) {
    nuxt.hook("components:dirs", (dirs) => {
      for (const dir of dirs) {
        if (typeof dir === "object" && dir.path.replaceAll("\\", "/").endsWith("/runtime/components/prose")) dir.global = false;
      }
    });
  },
});
