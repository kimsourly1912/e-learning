import { describe, expect, it } from "vitest";
import { inWorkerFetch } from "~/utils/rpc";
import type { EventFetchInit } from "~/utils/rpc";

// The client that server-rendered public pages use (decision 0023). Those pages are cached for everyone as the
// visitor view, so their API calls must never run as the person who loaded the page.

function recordingFetch() {
  const calls: { path: string; init: EventFetchInit }[] = [];
  const eventFetch = async (path: string, init: EventFetchInit) => {
    calls.push({ path, init });
    return new Response("{}");
  };
  return { calls, eventFetch };
}

describe("inWorkerFetch", () => {
  it("calls the API by path, as a visitor, even when the page request was signed in", async () => {
    const { calls, eventFetch } = recordingFetch();
    const request = new Request("https://learn.example/rpc/course/getPublic?data=%7B%7D", {
      headers: { cookie: "__Secure-better-auth.session_token=abc", authorization: "Bearer abc", accept: "application/json" },
    });

    await inWorkerFetch({ eventFetch })(request);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe("/rpc/course/getPublic?data=%7B%7D");
    // event.fetch lays these over the page request's headers, so an empty value is what removes the page's cookie.
    expect(calls[0]!.init.headers).toMatchObject({ cookie: "", authorization: "", accept: "application/json" });
  });

  it("refuses anything but GET while rendering", async () => {
    const { calls, eventFetch } = recordingFetch();
    const request = new Request("https://learn.example/rpc/course/update", { method: "POST", body: "{}" });

    await expect(inWorkerFetch({ eventFetch })(request)).rejects.toThrow("only call GET");
    expect(calls).toHaveLength(0);
  });
});
