import { mountSuspended } from "@nuxt/test-utils/runtime";
import { afterEach, describe, expect, it } from "vitest";
import AdUnit from "~/features/ads/AdUnit.vue";
import { openConsentChoices } from "~/features/ads/consent";

// The app's own runtime config, set the way the Worker's vars set it.
function setAds(values: { adsenseClient: string; adsenseSlot: string }) {
  Object.assign(useRuntimeConfig().public, values);
}

const adWindow = window as unknown as { adsbygoogle?: unknown[]; googlefc?: { callbackQueue?: Array<() => void>; showRevocationMessage?: () => void } };

afterEach(() => {
  delete adWindow.adsbygoogle;
  delete adWindow.googlefc;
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
    adWindow.googlefc!.callbackQueue![0]!();
    expect(opened).toBe(1);
  });

  it("does nothing when Google's script never loaded (an ad blocker)", () => {
    openConsentChoices();
    expect(() => adWindow.googlefc!.callbackQueue![0]!()).not.toThrow();
  });
});
