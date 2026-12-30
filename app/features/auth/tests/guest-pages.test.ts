import { describe, expect, it } from "vitest";
import { guestPageRedirect } from "~/features/auth/utils/guest-pages";

const learner = { id: "learner" };

interface RedirectOptions {
  address: string;
  user: object | null;
}

function redirect(options: RedirectOptions) {
  const { address, user } = options;
  const { path, query } = useRouter().resolve(address);
  return guestPageRedirect({ path, query, user });
}

describe("guestPageRedirect", () => {
  it.each(["/sign-in", "/sign-up", "/reset-password", "/verify-email"])("%s opens for a visitor and sends a signed-in user on", (path) => {
    expect(redirect({ address: path, user: null })).toBeNull();
    expect(redirect({ address: path, user: learner })).toBe("/");
    expect(redirect({ address: `${path}?returnTo=/settings`, user: learner })).toBe("/settings");
    expect(redirect({ address: `${path}?returnTo=//evil.example`, user: learner })).toBe("/");
  });

  it("lets a signed-in user sign in again, or reset the password they forgot, but not sign up", () => {
    expect(redirect({ address: "/sign-in?returnTo=/settings&reauth=1", user: learner })).toBeNull();
    expect(redirect({ address: "/reset-password?reauth=1", user: learner })).toBeNull();
    expect(redirect({ address: "/sign-up?reauth=1", user: learner })).toBe("/");
  });

  it("opens the emailed reset link whoever is signed in", () => {
    expect(redirect({ address: "/reset-password?token=abc", user: learner })).toBeNull();
    expect(redirect({ address: "/reset-password?error=INVALID_TOKEN", user: learner })).toBeNull();
  });

  it("opens a new account's emailed link whoever is signed in", () => {
    for (const user of [null, learner]) {
      expect(redirect({ address: "/verify-email?returnTo=/settings&token=choose-1", user })).toBeNull();
      expect(redirect({ address: "/verify-email?returnTo=/&error=INVALID_TOKEN", user })).toBeNull();
    }
  });
});
