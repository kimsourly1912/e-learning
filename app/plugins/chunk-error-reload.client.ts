// After a deploy, an open tab still points at the old build's JS chunks, which are gone. Loading one fails with
// "Failed to fetch dynamically imported module". Nuxt's default ("automatic") reloads only when that happens during
// a route change; a chunk that fails anywhere else (a lazy component, a layout) shows the 500 error page instead.
//
// This reloads the page once, at the page the learner was going to (or is on), for every chunk error. Nuxt's
// reloadNuxtApp skips a second reload of the same path within 10 seconds, so a chunk that is really broken shows
// the error page instead of reloading forever. We don't use Nuxt's "automatic-immediate" mode: it also reloads
// every open tab as soon as the hourly new-build check sees a deploy, which would throw away an exam answer or an
// unsaved lesson edit. Decision 0018.
export default defineNuxtPlugin({
  name: "chunk-error-reload",
  setup(nuxtApp) {
    const router = useRouter();
    const config = useRuntimeConfig();
    let navigatingTo: string | null = null;

    router.beforeEach((to) => {
      navigatingTo = to.fullPath;
    });
    router.afterEach(() => {
      navigatingTo = null;
    });

    nuxtApp.hook("app:chunkError", () => {
      const path = navigatingTo ?? router.currentRoute.value.fullPath;
      reloadNuxtApp({ path: `${config.app.baseURL.replace(/\/$/, "")}${path}`, persistState: true });
    });
  },
});
