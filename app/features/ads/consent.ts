// Google's consent message (AdSense > Privacy & messaging, the European regulations message) is loaded by the AdSense code
// itself (decision 0037). The site only adds a link that opens it again, so a visitor can change a choice.
// Google's Funding Choices script defines `googlefc`. A function pushed on `googlefc.callbackQueue` runs when the script is
// ready (at once if it already is). Google's help pages couldn't be read while building this: check the API name in
// AdSense > Privacy & messaging when ads go live (docs/launch.md).

interface FundingChoices {
  callbackQueue?: Array<() => void>;
  showRevocationMessage?: () => void;
}

/** Opens Google's consent message again, so the visitor can change or withdraw their choices. */
export function openConsentChoices() {
  const target = window as unknown as { googlefc?: FundingChoices };
  const choices = (target.googlefc ??= {});
  const queue = (choices.callbackQueue ??= []);
  queue.push(() => target.googlefc?.showRevocationMessage?.());
}
