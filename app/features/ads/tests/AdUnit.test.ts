import { mountSuspended } from "@nuxt/test-utils/runtime";
import { afterEach, describe, expect, it } from "vitest";
import AdUnit from "~/features/ads/components/AdUnit.vue";
import { openConsentChoices, watchConsentApplies } from "~/features/ads/utils/consent";

// The app's own runtime config, set the way the Worker's vars set it.
function setAds(values: { adsenseClient: string; adsenseSlot: string }) {
  Object.assign(useRuntimeConfig().public, values);
}

type QueueItem = (() => void) | { CONSENT_API_READY?: () => void };
type TcfListener = (data: { gdprApplies?: boolean } | null, success: boolean) => void;

const adWindow = window as unknown as {
  adsbygoogle?: unknown[];
  googlefc?: { callbackQueue?: QueueItem[]; showRevocationMessage?: () => void };
  __tcfapi?: (command: string, version: number, listener: TcfListener) => void;
};

afterEach(() => {
  delete adWindow.adsbygoogle;
  delete adWindow.googlefc;
  delete adWindow.__tcfapi;
});

describe("AdUnit", () => {
  it("shows one responsive ad box and asks AdSense to fill it, from component code", async () => {
    setAds({ adsenseClient: "ca-pub-1234567890123456", adsenseSlot: "1234567890" });
    const wrapper = await mountSuspended(AdUnit);
    const box = wrapper.get("ins.adsbygoogle");
    expect(box.attributes("data-ad-client")).toBe("ca-pub-1234567890123456");
    expect(box.attributes("data-ad-slot")).toBe("1234567890");
    expect(box.attributes("data-full-width-responsive")).toBe("true");
    expect(adWindow.adsbygoogle).toEqual([{}]);
  });

  it("shows nothing and loads nothing while the publisher id or the ad unit id is missing or malformed", async () => {
    for (const off of [
      { adsenseClient: "", adsenseSlot: "1234567890" },
      { adsenseClient: "ca-pub-1234567890123456", adsenseSlot: "" },
      { adsenseClient: "pub-123", adsenseSlot: "12" },
    ]) {
      setAds(off);
      const wrapper = await mountSuspended(AdUnit);
      expect(wrapper.find("ins").exists(), JSON.stringify(off)).toBe(false);
      expect(adWindow.adsbygoogle).toBeUndefined();
    }
  });
});

describe("openConsentChoices", () => {
  it("queues Google's revocation message, which runs when its script is ready", () => {
    let opened = 0;
    openConsentChoices();
    expect(adWindow.googlefc?.callbackQueue).toHaveLength(1);
    adWindow.googlefc!.showRevocationMessage = () => {
      opened += 1;
    };
    const queued = adWindow.googlefc!.callbackQueue![0]!;
    if (typeof queued !== "function") throw new Error("expected a function on Google's queue");
    queued();
    expect(opened).toBe(1);
  });

  it("does nothing when Google's script never loaded (an ad blocker)", () => {
    openConsentChoices();
    const queued = adWindow.googlefc!.callbackQueue![0]!;
    if (typeof queued !== "function") throw new Error("expected a function on Google's queue");
    expect(queued).not.toThrow();
  });
});

describe("watchConsentApplies", () => {
  /** Runs what waits on Google's queue the way its script does once `__tcfapi` is defined. */
  function googleReady(answer: { data: { gdprApplies?: boolean } | null; success: boolean }) {
    const calls: Array<{ command: string; version: number }> = [];
    adWindow.__tcfapi = (command, version, listener) => {
      calls.push({ command, version });
      listener(answer.data, answer.success);
    };
    for (const item of adWindow.googlefc?.callbackQueue ?? []) {
      if (typeof item !== "function") item.CONSENT_API_READY?.();
    }
    return calls;
  }

  it("says yes once Google's message applies to the visitor (the EU regulations)", () => {
    const answers: boolean[] = [];
    watchConsentApplies({ onChange: (applies) => answers.push(applies) });
    expect(answers).toEqual([]);
    expect(googleReady({ data: { gdprApplies: true }, success: true })).toEqual([{ command: "addEventListener", version: 0 }]);
    expect(answers).toEqual([true]);
  });

  it("says no outside the regulated regions, or when Google's answer failed", () => {
    for (const answer of [
      { data: { gdprApplies: false }, success: true },
      { data: {}, success: true },
      { data: { gdprApplies: true }, success: false },
      { data: null, success: true },
    ]) {
      delete adWindow.googlefc;
      const answers: boolean[] = [];
      watchConsentApplies({ onChange: (applies) => answers.push(applies) });
      googleReady(answer);
      expect(answers, JSON.stringify(answer)).toEqual([false]);
    }
  });

  it("says nothing while Google's script never loads (an ad blocker)", () => {
    const answers: boolean[] = [];
    watchConsentApplies({ onChange: (applies) => answers.push(applies) });
    // Google never defines `__tcfapi`: even if something ran the queue, there is nothing to ask.
    expect(() => {
      for (const item of adWindow.googlefc?.callbackQueue ?? []) {
        if (typeof item !== "function") item.CONSENT_API_READY?.();
      }
    }).not.toThrow();
    expect(answers).toEqual([]);
  });
});
