import { adsenseClient } from "#shared/utils/ad-pages";

/**
 * Adds the AdSense loader to the head of an ad page (home, catalog, course page). Only these pages call it, so a lesson,
 * quiz, exam, verify, legal or signed-in page never gets the script. The server puts its nonce on this tag (decision 0037),
 * which is why it comes from `useHead` and not from an inline script. Does nothing while no publisher id is set.
 *
 * Server only: the browser hides a script's nonce once the page is parsed, so Nuxt's head code in the browser can't see
 * that the tag the server wrote is the one it wants, and adds a second loader (without a nonce). Every ad page is
 * server-rendered, and a move onto an ad page from any other page is a full page load, so the server's tag is always there.
 */
export function useAdSense() {
  const client = adsenseClient(useRuntimeConfig().public.adsenseClient);
  if (!client || !import.meta.server) return;
  useHead({
    script: [
      {
        src: `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`,
        async: true,
        crossorigin: "anonymous",
      },
    ],
  });
}
