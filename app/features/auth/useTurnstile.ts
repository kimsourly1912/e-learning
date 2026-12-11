import { onBeforeUnmount, onMounted, ref } from "vue";
import type { Ref } from "vue";

// Cloudflare Turnstile, rendered explicitly into one element. The token goes to the server in the
// x-captcha-response header; the server checks it with Cloudflare. A token works once, so reset() after
// each submit. Only pages listed in TURNSTILE_PAGES (server CSP) may use this.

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
  const siteKey = useRuntimeConfig().public.turnstileSiteKey;
  let widgetId: string | undefined;

  onMounted(async () => {
    try {
      await loadScript();
      if (!element.value || !window.turnstile) return;
      widgetId = window.turnstile.render(element.value, {
        sitekey: siteKey,
        callback: (value: string) => { token.value = value; failed.value = false; },
        "expired-callback": () => { token.value = null; },
        "error-callback": () => { token.value = null; failed.value = true; },
      });
    } catch {
      failed.value = true;
    }
  });

  onBeforeUnmount(() => {
    if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
  });

  function reset() {
    token.value = null;
    if (widgetId && window.turnstile) window.turnstile.reset(widgetId);
  }

  return { token, failed, reset };
}
