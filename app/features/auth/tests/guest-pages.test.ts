import { describe, expect, it } from "vitest";
import { guestPageRedirect, verifyEmailCallback } from "~/features/auth";

const verified = { emailVerified: true };
const unverified = { emailVerified: false };

function redirect(address: string, user: { emailVerified: boolean } | null) {
  const { path, query } = useRouter().resolve(address);
  return guestPageRedirect({ path, query, user });
}

describe("guestPageRedirect", () => {
  it.each(["/sign-in", "/sign-up", "/reset-password"])("%s opens for a visitor and sends a signed-in user on", (path) => {
    expect(redirect(path, null)).toBeNull();
    expect(redirect(path, unverified)).toBe("/");
    expect(redirect(`${path}?returnTo=/settings`, verified)).toBe("/settings");
    expect(redirect(`${path}?returnTo=//evil.example`, verified)).toBe("/");
  });

  it("lets a signed-in user sign in again, or reset the password they forgot, but not sign up", () => {
    expect(redirect("/sign-in?returnTo=/settings&reauth=1", verified)).toBeNull();
    expect(redirect("/reset-password?reauth=1", verified)).toBeNull();
    expect(redirect("/sign-up?reauth=1", verified)).toBe("/");
  });

  it("opens the emailed reset link whoever is signed in", () => {
    expect(redirect("/reset-password?token=abc", verified)).toBeNull();
    expect(redirect("/reset-password?error=INVALID_TOKEN", verified)).toBeNull();
  });

  it("keeps /verify-email for an unverified user and the emailed link's answer", () => {
    expect(redirect("/verify-email?returnTo=/settings", unverified)).toBeNull();
    expect(redirect("/verify-email?returnTo=/settings", verified)).toBe("/settings");
    for (const user of [null, unverified, verified]) {
      expect(redirect(verifyEmailCallback("/settings"), user)).toBeNull();
      expect(redirect("/verify-email?returnTo=/&error=TOKEN_EXPIRED", user)).toBeNull();
    }
  });

  it("sends a visitor on /verify-email to sign in, then back", () => {
    const target = redirect("/verify-email?returnTo=/settings", null);
    const { path, query } = useRouter().resolve(target!);
    expect(path).toBe("/sign-in");
    expect(query.returnTo).toBe("/verify-email?returnTo=%2Fsettings");
  });
});
