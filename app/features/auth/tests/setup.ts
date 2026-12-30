import { vi } from "vitest";
import { useSignedIn } from "~/features/auth/composables/useSignedIn";

// The admin and author pages' guard asks the server who is signed in (decision 0094), and there is no server here. After
// `setSignedIn(true)` a test's account may open both areas; without it the call goes out and gets no answer, as before. A
// test about the guards or the auth client mocks or unmocks this module itself.
vi.mock("~/features/auth/utils/auth-client", async (importOriginal) => {
  const { authClient } = await importOriginal<typeof import("~/features/auth/utils/auth-client")>();
  const user = { emailVerified: true, isAdmin: true, authorStatus: "active" };
  const get = (client: typeof authClient, name: string) => {
    if (name === "getSession" && useSignedIn().value) return async () => ({ data: { user }, error: null });
    return Reflect.get(client, name) as unknown;
  };
  return { authClient: new Proxy(authClient, { get: (client, name) => get(client, String(name)) }) };
});
