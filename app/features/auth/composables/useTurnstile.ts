import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Ref } from "vue";

// Cloudflare Turnstile, rendered explicitly into one element. The token goes to the server in the
// x-captcha-response header; the server checks it with Cloudflare. A token works once, so reset() after
// each submit. Only pages listed in TURNSTILE_PAGES (shared/utils/turnstile-pages.ts) may use this. The
// element may appear later (inside a v-if that waits for the session): the widget renders when it does.

interface TurnstileApi {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<void> | undefined;

function loadScript() {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = undefined;
      reject(new Error("Turnstile failed to load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function useTurnstile(element: Ref<HTMLElement | null>) {
  const token = ref<string | null>(null);
  const failed = ref(false);
  const scriptReady = ref(false);
  const siteKey = useRuntimeConfig().public.turnstileSiteKey;
  const colorMode = useColorMode();
  let widgetId: string | undefined;

  function removeWidget() {
    if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    widgetId = undefined;
    token.value = null;
  }

  function render(target: HTMLElement | null) {
    removeWidget();
    if (!target || !window.turnstile) return;
    widgetId = window.turnstile.render(target, {
      sitekey: siteKey,
      theme: colorMode.value === "dark" ? "dark" : "light",
      callback: (value: string) => { token.value = value; failed.value = false; },
      "expired-callback": () => { token.value = null; },
      "error-callback": () => { token.value = null; failed.value = true; },
    });
  }

  watch([element, scriptReady], ([target, ready]) => {
    if (ready) render(target);
  }, { flush: "post" });

  onMounted(async () => {
    try {
      await loadScript();
      scriptReady.value = true;
    } catch {
      failed.value = true;
    }
  });

  onBeforeUnmount(removeWidget);

  function reset() {
    token.value = null;
    if (widgetId && window.turnstile) window.turnstile.reset(widgetId);
  }

  return { token, failed, reset };
}
