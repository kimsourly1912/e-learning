import { beforeEach, describe, expect, it, vi } from "vitest";
import { DISCARD_MAX_BYTES } from "#server/http/early-error";
import { MAX_SMALL_BODY_BYTES } from "#server/utils/body-size";
import entry from "#server/worker-entry";

// The built Worker's entry with Nitro's own replaced: what reaches Nitro, and what is answered before it.

const nitro = vi.hoisted(() => ({ fetch: vi.fn(), scheduled: vi.fn() }));
vi.mock("nitropack/presets/cloudflare/runtime/cloudflare-module", () => ({ default: nitro }));

const env = {};
const context = {};
const SITE = "https://learn.example";

beforeEach(() => {
  nitro.fetch.mockReset().mockResolvedValue(new Response("nitro"));
});

function post(options: { path: string; length: string | null; body?: BodyInit }) {
  const { path, length, body = "x" } = options;
  const headers = new Headers({ "content-type": "application/json" });
  if (length !== null) headers.set("content-length", length);
  return new Request(`${SITE}${path}`, { method: "POST", headers, body, duplex: "half" } as RequestInit);
}

describe("worker entry", () => {
  it("hands Nitro the same request, unread, and keeps its scheduled handler", async () => {
    const request = post({ path: "/api/auth/sign-in/email", length: "1" });
    expect(await (await entry.fetch(request, env, context)).text()).toBe("nitro");
    expect(nitro.fetch).toHaveBeenCalledExactlyOnceWith(request, env, context);
    expect(request.bodyUsed).toBe(false);
    expect(entry).toMatchObject({ scheduled: nitro.scheduled });
  });

  it("answers a body that is too large, or has no length, without Nitro, in the app's error format", async () => {
    const large = await entry.fetch(post({ path: "/api/auth/x", length: String(MAX_SMALL_BODY_BYTES + 1) }), env, context);
    expect(large.status).toBe(413);
    const requestId = large.headers.get("x-request-id");
    expect(await large.json()).toEqual({ code: "PAYLOAD_TOO_LARGE", status: 413, message: expect.any(String), data: { requestId } });
    expect(large.headers.get("cache-control")).toBe("private, no-store");
    expect(large.headers.get("x-content-type-options")).toBe("nosniff");

    const unknown = await entry.fetch(post({ path: "/rpc/quiz/submit", length: null }), env, context);
    expect(unknown.status).toBe(411);
    expect(await unknown.json()).toMatchObject({ json: { code: "LENGTH_REQUIRED" } });
    expect(nitro.fetch).not.toHaveBeenCalled();
  });

  it("stops reading a refused body that never ends", async () => {
    let sent = 0;
    const chunk = new Uint8Array(1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    expect((await entry.fetch(post({ path: "/api/auth/x", length: null, body }), env, context)).status).toBe(411);
    expect(sent).toBeLessThanOrEqual(DISCARD_MAX_BYTES + 3 * chunk.byteLength);
  });
});
