import { fileURLToPath } from "node:url";
import { SCHEDULED_TASKS } from "./server/scheduled-tasks";

const PUBLIC_PAGE_CACHE = "public, max-age=60";

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2026-12-01",
  devtools: { enabled: true },

  modules: ["@nuxt/eslint", "@nuxt/ui", "@nuxthub/core"],

  css: ["~/assets/css/main.css"],

  // Before paint: the signed-in class from the browser's hint (decision 0043), so the account links don't jump on load.
  // Keep the key and class in step with app/features/auth/composables/useSignedIn.ts. The CSP hashes this script like Nuxt's own.
  app: {
    head: {
      // The site is English only: screen readers need to be told.
      htmlAttrs: { lang: "en" },
      link: [
        { rel: "icon", type: "image/svg+xml", href: "/favicon.svg", sizes: "any" },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      ],
      script: [
        {
          innerHTML:
            'try{var c=document.documentElement.classList;if(localStorage.getItem("auth:signed-in")==="1")c.add("signed-in");for(var h of ["author:is-author","admin:is-admin","can-apply:can-apply"]){var p=h.split(":");if(localStorage.getItem("auth:"+p[0])==="1")c.add(p[1])}}catch(e){}',
          tagPosition: "head",
        },
      ],
    },
  },

  // Light and dark (decision 0042): Nuxt UI's color-mode module follows the device until the visitor uses the header
  // button. No @nuxt/fonts: it fetches from font APIs at build time; Inter comes from @fontsource-variable/inter in
  // main.css instead (decision 0040).
  // prose: the themes of the prose components document lessons render (modules/prose-not-global.ts keeps them non-global).
  ui: { fonts: false, prose: true },

  // The owner's legal texts are written in docs/legal and shown by the /privacy and /terms pages.
  // An absolute path: the dev server resolves a relative one from the importing page's folder.
  alias: { "#legal": fileURLToPath(new URL("./docs/legal", import.meta.url)) },

  // Icons are bundled into the client: no runtime fetch from the Iconify API (an outside service the CSP
  // would block anyway). Nuxt UI's own icons are listed because the scan only sees our source.
  icon: {
    serverBundle: false,
    clientBundle: {
      scan: true,
      icons: [
        "lucide:loader-circle",
        "lucide:x",
        "lucide:check",
        "lucide:chevron-down",
        "lucide:info",
        "lucide:circle-alert",
        "lucide:circle-check",
        "lucide:circle-x",
        "lucide:triangle-alert",
        "lucide:external-link",
        "lucide:key-round",
        "lucide:eye",
        "lucide:eye-off",
        "lucide:minus",
        // Public course pages (names picked at run time, so the scan can't see them).
        "lucide:circle-play",
        "lucide:file-text",
        "lucide:list-checks",
        "lucide:award",
        "lucide:star",
        "lucide:medal",
        "lucide:bookmark-check",
        "lucide:lock",
        "lucide:graduation-cap",
        // Lesson player and My learning (M8).
        "lucide:sparkles",
        "lucide:file-down",
        "lucide:arrow-left",
        "lucide:arrow-right",
        "lucide:book-open",
        // Catalog empty and no-match states (CatalogStatePanel).
        "lucide:search",
        "lucide:folder-search",
        // Leaderboard, badges and nickname reports (M12). Badge icons are picked at run time.
        "lucide:flag",
        "lucide:flame",
        "lucide:trophy",
        // Author stats link (M13).
        "lucide:chart-column",
        // Light and dark button (decision 0042).
        "lucide:sun",
        "lucide:moon",
        // The visual lesson editor (M17): the block catalog's icons, the toolbars and the block menu. Picked from data.
        "lucide:arrow-down",
        "lucide:arrow-down-a-z",
        "lucide:arrow-down-to-line",
        "lucide:arrow-down-z-a",
        "lucide:arrow-left-to-line",
        "lucide:arrow-right-to-line",
        "lucide:arrow-up-to-line",
        "lucide:ban",
        "lucide:move",
        "lucide:move-horizontal",
        "lucide:paint-bucket",
        "lucide:sliders-horizontal",
        "lucide:text-align-start",
        "lucide:trash",
        "lucide:arrow-right-left",
        "lucide:arrow-up",
        "lucide:bold",
        "lucide:chevrons-up-down",
        // The year buttons of UCalendar (the audit log's date filter).
        "lucide:chevrons-left",
        "lucide:chevrons-right",
        "lucide:code",
        "lucide:code-xml",
        "lucide:copy",
        "lucide:database",
        "lucide:file-code",
        "lucide:git-fork",
        "lucide:grip-vertical",
        "lucide:heading-2",
        "lucide:heading-3",
        "lucide:heading-4",
        "lucide:image",
        "lucide:italic",
        "lucide:lightbulb",
        "lucide:link",
        "lucide:list",
        "lucide:list-ordered",
        "lucide:octagon-alert",
        "lucide:panel-top",
        "lucide:panels-top-left",
        "lucide:pencil-line",
        "lucide:pilcrow",
        "lucide:plus",
        "lucide:redo-2",
        "lucide:square",
        "lucide:square-code",
        "lucide:strikethrough",
        "lucide:table",
        "lucide:terminal",
        "lucide:text-quote",
        "lucide:trash-2",
        "lucide:undo-2",
        "lucide:workflow",
      ],
    },
  },

  // D1 (binding DB) and R2 (binding BLOB) come from wrangler.jsonc per environment.
  // In dev, NuxtHub uses a local SQLite file and a local blob folder in .data/.
  hub: {
    db: "sqlite",
    blob: true,
  },

  // Server-only values come from Worker secrets (wrangler secret put NUXT_...), never from the repo.
  // Public values and the sender address are wrangler.jsonc vars per environment.
  runtimeConfig: {
    betterAuthSecret: "", // NUXT_BETTER_AUTH_SECRET (secret, at least 32 characters)
    googleClientId: "", // NUXT_GOOGLE_CLIENT_ID
    googleClientSecret: "", // NUXT_GOOGLE_CLIENT_SECRET (secret)
    turnstileSecretKey: "", // NUXT_TURNSTILE_SECRET_KEY (secret)
    pexelsApiKey: "", // NUXT_PEXELS_API_KEY (secret, optional): the author's free photo search; empty turns it off
    emailFrom: "", // NUXT_EMAIL_FROM: the sender address on the domain onboarded to Email Sending
    // NUXT_SEARCH_INDEXING=true lets search engines index this deployment (production only). Unset, every response
    // sends `X-Robots-Tag: noindex`, so staging and local copies stay out of search results.
    searchIndexing: false,
    public: {
      // Public site URL, for absolute links (verify URLs, email links). NUXT_PUBLIC_SITE_URL.
      siteUrl: "http://localhost:3000",
      // NUXT_PUBLIC_TURNSTILE_SITE_KEY. Default: Cloudflare's published always-pass test key, for `nuxt dev`.
      turnstileSiteKey: "1x00000000000000000000AA",
      // NUXT_PUBLIC_ADSENSE_CLIENT: the AdSense publisher id ("ca-pub-" and 16 digits). Empty: no ads, every page keeps
      // the strict hash CSP. Set: ad pages (shared/utils/ad-pages.ts) get the nonce CSP AdSense needs (decision 0037),
      // and /ads.txt names the publisher.
      adsenseClient: "",
      // NUXT_PUBLIC_ADSENSE_SLOT: the id (10 digits) of the one responsive display ad unit made in AdSense, used for every
      // ad box. Empty: the ad pages load AdSense (and its consent message) but show no ad boxes.
      adsenseSlot: "",
    },
  },

  // Signed-in and form pages are SPA: personal data never goes through server rendering or caches.
  // Public pages (home, catalog, course page) are server-rendered as a visitor sees them, the same for everyone, so
  // browsers may keep them a minute (plan M6 "short cache"); the account view is added in the browser.
  routeRules: {
    "/": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    "/courses": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    "/courses/**": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    // The verify page shows a learner's full name: kept out of search engines (owner's decision, Dec 12, 2026), and
    // kept a minute by the visitor's own browser only, never by a shared cache, so a deleted account's name and
    // "Valid" don't linger in a proxy (M13 review).
    // The legal pages (M14): the owner's text, the same for everyone, strict CSP and no ads.
    "/privacy": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    "/terms": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    // The public lesson file format (M18): text from a committed manifest, the same for everyone, strict CSP and no ads.
    "/lesson-format": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    // The public course file format (M19): the same kind of page.
    "/course-format": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    // The public docs (decision 0074): text built from content/docs, strict CSP and no ads.
    "/docs": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    "/docs/**": { headers: { "cache-control": PUBLIC_PAGE_CACHE } },
    "/verify/**": { headers: { "cache-control": "private, max-age=60", "x-robots-tag": "noindex" } },
    "/sign-in": { ssr: false },
    "/sign-up": { ssr: false },
    "/verify-email": { ssr: false },
    "/reset-password": { ssr: false },
    "/settings": { ssr: false },
    "/author/**": { ssr: false },
    // The nickname queue moved to the admin area (M27).
    "/author/reports": { redirect: "/admin/reports" },
    // The address the admin's email about a new request opens (M27). One request's page is /admin/applications/<id>.
    "/admin/applications": { redirect: "/admin/authors?view=requests" },
    // The admin's pages and the author application (M27): the signed-in account's own, SPA, never in search results.
    "/admin/**": { ssr: false, headers: { "x-robots-tag": "noindex" } },
    "/become-an-author": { ssr: false, headers: { "x-robots-tag": "noindex" } },
    // The Allow page an AI's link opens (M26): the signed-in account's own.
    "/approve": { ssr: false, headers: { "x-robots-tag": "noindex" } },
    // Lesson player and My learning (M8): personal progress, SPA, no ads. A player address is never the one to find in
    // search: a published course's lesson lives under /courses/ (decision 0083). The header keeps them out of search
    // results in production too, before any script runs (the page's own robots meta tag needs JavaScript).
    "/learn/**": { ssr: false, headers: { "x-robots-tag": "noindex" } },
    "/my-learning": { ssr: false },
    // The boards (M12): a SPA with no shared cache, so hiding from the board shows at once.
    "/leaderboard": { ssr: false },
  },

  // The cloudflare_module preset makes NuxtHub pick the R2 driver, which needs a real binding.
  // In dev, keep files in .data/blob instead, next to the local SQLite database.
  $development: {
    hub: {
      blob: { driver: "fs", dir: ".data/blob" },
    },
    // `pnpm dev:seed`: registered here only, so no build holds the dev accounts or their password.
    nitro: { tasks: { "dev:seed": { handler: "~~/server/dev/seed-task.ts" } } },
  },

  // The built Worker's entry: Nitro's own, with the body size check in front (decision 0090). Builds only: `nuxt dev` runs
  // Nitro's dev server, which has another entry.
  $production: {
    nitro: { entry: fileURLToPath(new URL("./server/worker-entry.ts", import.meta.url)) },
  },

  // Component tests (Vitest "nuxt" project) load Nuxt without the server. NuxtHub's database setup copies the
  // migrations folder on every load, and two loads at once race on it, so it is off in test mode.
  $test: {
    hub: { db: false, blob: false },
  },

  nitro: {
    preset: "cloudflare_module",
    experimental: { tasks: true },
    scheduledTasks: SCHEDULED_TASKS,
  },

  typescript: {
    strict: true,
    // Type-check repo tooling and unit tests too (they run in Node, like nuxt.config.ts).
    nodeTsConfig: {
      include: [
        "../test/**/*.ts",
        "../scripts/**/*.ts",
        "../vitest.config.ts",
        "../eslint.config.mjs",
        "../playwright.config.ts",
      ],
      // The e2e helpers type their API client with the shared contract (a type-only import). The visual editor's
      // round-trip tests and script (M17) run the server's allowlist, as Vitest's unit project does.
      compilerOptions: {
        paths: { "#shared": ["../shared"], "#shared/*": ["../shared/*"], "#server/*": ["../server/*"] },
      },
    },
  },

  eslint: {
    config: {
      stylistic: false,
    },
  },
});
