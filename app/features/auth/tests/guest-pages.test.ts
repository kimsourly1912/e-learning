import { describe, expect, it } from "vitest";
import { guestPageRedirect, verifyEmailCallback } from "~/features/auth/utils/guest-pages";

const verified = { emailVerified: true };
const unverified = { emailVerified: false };

interface RedirectOptions {
  address: string;
  user: { emailVerified: boolean } | null;
}

function redirect(options: RedirectOptions) {
  const { address, user } = options;
  const { path, query } = useRouter().resolve(address);
  return guestPageRedirect({ path, query, user });
}

describe("guestPageRedirect", () => {
  it.each(["/sign-in", "/sign-up", "/reset-password"])("%s opens for a visitor and sends a signed-in user on", (path) => {
    expect(redirect({ address: path, user: null })).toBeNull();
    expect(redirect({ address: path, user: unverified })).toBe("/");
    expect(redirect({ address: `${path}?returnTo=/settings`, user: verified })).toBe("/settings");
    expect(redirect({ address: `${path}?returnTo=//evil.example`, user: verified })).toBe("/");
  });

  it("lets a signed-in user sign in again, or reset the password they forgot, but not sign up", () => {
    expect(redirect({ address: "/sign-in?returnTo=/settings&reauth=1", user: verified })).toBeNull();
    expect(redirect({ address: "/reset-password?reauth=1", user: verified })).toBeNull();
    expect(redirect({ address: "/sign-up?reauth=1", user: verified })).toBe("/");
  });

  it("opens the emailed reset link whoever is signed in", () => {
    expect(redirect({ address: "/reset-password?token=abc", user: verified })).toBeNull();
    expect(redirect({ address: "/reset-password?error=INVALID_TOKEN", user: verified })).toBeNull();
  });

  it("keeps /verify-email for an unverified user and the emailed link's answer", () => {
    expect(redirect({ address: "/verify-email?returnTo=/settings", user: unverified })).toBeNull();
    expect(redirect({ address: "/verify-email?returnTo=/settings", user: verified })).toBe("/settings");
    for (const user of [null, unverified, verified]) {
      expect(redirect({ address: verifyEmailCallback("/settings"), user })).toBeNull();
      expect(redirect({ address: "/verify-email?returnTo=/&error=TOKEN_EXPIRED", user })).toBeNull();
    }
  });

  it("sends a visitor on /verify-email to sign in, then back", () => {
    const target = redirect({ address: "/verify-email?returnTo=/settings", user: null });
    const { path, query } = useRouter().resolve(target!);
    expect(path).toBe("/sign-in");
    expect(query.returnTo).toBe("/verify-email?returnTo=%2Fsettings");
  });
});
