import { needsFullLoad } from "#shared/utils/ad-pages";

// The one place that keeps a page from running with another page's rules (needsFullLoad). A browser keeps the CSP of the
// document it loaded, and an ad script keeps running across client-side navigation, so some moves must load a new
// document from the server, which sends that page's own CSP:
// - onto a lesson page or the exam from any other page, ads on or off: only those pages' CSP allows the videos (decision
//   0083). Between two lesson pages nothing reloads.
// - onto a page with the Turnstile check (sign-in, sign-up, ...) from any other page: only those pages' CSP allows it
//   (decision 0090).
// - while ads are on, between an ad page (home, catalog, course page; nonce CSP) and any other page (strict hash CSP),
//   so a lesson, exam or Settings never keeps the ad rules or the ad script (decision 0037).
// The first navigation (right after the document loaded) is never reloaded: the server already sent its CSP. A middleware
// that redirects during it must ask for a full load itself (`external`).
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
      const url = new URL(`${config.app.baseURL.replace(/\/$/, "")}${to.fullPath}`, window.location.origin).href;
      if (window.location.href === url) {
        // The browser's Back or Forward: the address has already changed. Refusing the move would make vue-router go
        // back to the old address and cancel the load, so the move is left waiting for the new document.
        window.location.reload();
        return new Promise<void>(() => {});
      }
      window.location.assign(url);
      return false;
    });
  },
});
