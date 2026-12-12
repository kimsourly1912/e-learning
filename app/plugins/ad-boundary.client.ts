import { needsFullLoad } from "#shared/utils/ad-pages";

// Ad pages (home, catalog, course page) get the looser nonce CSP that AdSense needs, and every other page keeps the
// strict hash CSP (decision 0037). A browser keeps the CSP of the document it loaded, and an ad script keeps running
// across client-side navigation. So while ads are on, a move between an ad page and any other page loads a new
// document from the server, which sends that page's own CSP and no ad script. Without this, a learner who starts on
// home and clicks into a lesson, exam or Settings would keep the ad rules and the ad script there.
// The first navigation (right after the document loaded) is never reloaded: the server already sent its CSP.
export default defineNuxtPlugin({
  name: "ad-boundary",
  setup() {
    const router = useRouter();
    const config = useRuntimeConfig();

    router.beforeEach((to, from) => {
      const firstLoad = from.matched.length === 0;
      if (!needsFullLoad({ from: from.fullPath, to: to.fullPath, firstLoad, adsenseClient: config.public.adsenseClient })) {
        return;
      }
      window.location.assign(`${config.app.baseURL.replace(/\/$/, "")}${to.fullPath}`);
      return false;
    });
  },
});
