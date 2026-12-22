import { logError } from "#server/utils/log";
import { sharedError } from "#server/utils/errors";

// Turnstile for our own procedures (M27). Better Auth's captcha plugin covers its own endpoints only.

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 5000;

export interface TurnstileVerifierOptions {
  /** Empty refuses every token: a missing key never turns protection off. */
  secretKey: string;
  /** cf-connecting-ip, when known. */
  remoteIp?: string;
  requestId?: string;
  /** Tests give a fake. */
  fetcher?: typeof fetch;
}

/** Whether Cloudflare accepts a token: true only for `success: true`. 503 UNAVAILABLE when it can't be asked. */
export function createTurnstileVerifier(options: TurnstileVerifierOptions) {
  const { secretKey, remoteIp, requestId, fetcher = fetch } = options;

  return async function verifyTurnstile(token: string) {
    if (secretKey === "") {
      logError({
        message: "turnstile secret is missing",
        error: new Error("NUXT_TURNSTILE_SECRET_KEY is not set"),
        fields: { requestId },
      });
      throw sharedError({ code: "UNAVAILABLE" });
    }
    try {
      const response = await fetcher(VERIFY_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ secret: secretKey, response: token, ...(remoteIp ? { remoteip: remoteIp } : {}) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`siteverify answered ${response.status}`);
      const result: unknown = await response.json();
      return typeof result === "object" && result !== null && "success" in result && result.success === true;
    } catch (error) {
      logError({ message: "turnstile check failed", error, fields: { requestId } });
      throw sharedError({ code: "UNAVAILABLE" });
    }
  };
}
