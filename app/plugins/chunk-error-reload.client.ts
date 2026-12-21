// After a deploy, an open tab still points at the old build's JS chunks, which are gone. Loading one fails with
// "Failed to fetch dynamically imported module". Nuxt's default ("automatic") reloads only when that happens during
// a route change; a chunk that fails anywhere else (a lazy component, a layout) shows the 500 error page instead.
//
// This reloads the page once, at the page the learner was going to (or is on), for every chunk error. reloadNuxtApp
// skips a second reload of the same path within `ttl`, so a chunk that is really broken shows the error page instead
// of reloading forever. Nuxt's default ttl is 10 seconds; a slow phone can take longer than that to load the page
// and hit the broken chunk again, which would loop, so we use 60 seconds. We don't use Nuxt's "automatic-immediate" mode: it also reloads
// every open tab as soon as the hourly new-build check sees a deploy, which would throw away an exam answer or an
// unsaved lesson edit. Decision 0018.
const RELOAD_GUARD_MS = 60_000;

export default defineNuxtPlugin({
  name: "chunk-error-reload",
  setup(nuxtApp) {
    const router = useRouter();
    const config = useRuntimeConfig();
    let navigatingTo: string | null = null;

    // A global middleware, not router.beforeEach: Nuxt's own guard runs before ours and loads the page's named
    // middleware (guest, signed-in), whose chunk can be gone too. Global middleware runs before that load.
    addRouteMiddleware("chunk-error-target", (to) => {
      navigatingTo = to.fullPath;
    }, { global: true });
    router.afterEach(() => {
      navigatingTo = null;
    });

    nuxtApp.hook("app:chunkError", () => {
      const path = navigatingTo ?? router.currentRoute.value.fullPath;
      reloadNuxtApp({ path: `${config.app.baseURL.replace(/\/$/, "")}${path}`, persistState: true, ttl: RELOAD_GUARD_MS });
    });
  },
});
