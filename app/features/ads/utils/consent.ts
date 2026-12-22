// Google's consent message (AdSense > Privacy & messaging, the European regulations message) is loaded by the AdSense code
// itself (decision 0037). The site only adds a link that opens it again, so a visitor can change a choice.
// Google's Privacy & Messaging JavaScript API (developers.google.com/funding-choices/fc-api-docs): the script defines
// `googlefc`, and the only supported way to call it is to push onto `googlefc.callbackQueue`. A function runs once consent
// data is known; a map keyed `CONSENT_API_READY` runs once the consent framework's `__tcfapi` is defined. The message only
// applies where the EU regulations do (`gdprApplies`), so the link shows only there, as in Google's own example.

/** What `__tcfapi` reports to an event listener (only the field used here). */
interface TcData {
  gdprApplies?: boolean;
}

type TcfListener = (data: TcData | null, success: boolean) => void;
type QueueItem = (() => void) | { CONSENT_API_READY?: () => void };

interface FundingChoices {
  callbackQueue?: { push: (item: QueueItem) => unknown };
  showRevocationMessage?: () => void;
}

interface ConsentWindow {
  googlefc?: FundingChoices;
  __tcfapi?: (command: "addEventListener", version: number, listener: TcfListener) => void;
}

/** Google's queue, made if its script hasn't loaded yet: the script runs what waits there once it is ready. */
function fundingChoicesQueue() {
  const target = window as unknown as ConsentWindow;
  const choices = (target.googlefc ??= {});
  if (!choices.callbackQueue) {
    const queue: QueueItem[] = [];
    choices.callbackQueue = queue;
  }
  return choices.callbackQueue;
}

/** Opens Google's consent message again, so the visitor can change or withdraw their choices. */
export function openConsentChoices() {
  fundingChoicesQueue().push(() => (window as unknown as ConsentWindow).googlefc?.showRevocationMessage?.());
}

export interface WatchConsentOptions {
  /** Called with true once Google's message applies to this visitor, and with false when it doesn't or can't be told. */
  onChange: (applies: boolean) => void;
}

/**
 * Tells whether Google's consent message applies to this visitor (the EEA, the UK, Switzerland). Nothing is called
 * while Google's script never loads (ads off, an ad blocker), so the link stays hidden. Version 0 asks `__tcfapi` for
 * the latest version of the TCF spec, as Google's example does.
 */
export function watchConsentApplies(options: WatchConsentOptions) {
  const { onChange } = options;
  fundingChoicesQueue().push({
    CONSENT_API_READY: () => {
      (window as unknown as ConsentWindow).__tcfapi?.("addEventListener", 0, (data, success) => {
        onChange(success && data?.gdprApplies === true);
      });
    },
  });
}
