import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTurnstileVerifier } from "#server/utils/turnstile";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

interface VerifierWithOptions {
  respond: () => Promise<Response>;
  secretKey?: string;
}

function verifierWith(options: VerifierWithOptions) {
  const { respond, secretKey = "secret" } = options;
  const fetcher = vi.fn<typeof fetch>(respond);
  return { fetcher, verify: createTurnstileVerifier({ secretKey, remoteIp: "1.2.3.4", fetcher }) };
}

it("accepts a token only when Cloudflare says success: true", async () => {
  const { fetcher, verify } = verifierWith({ respond: async () => Response.json({ success: true }) });
  expect(await verify("token")).toBe(true);
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
  expect(JSON.parse(init?.body as string)).toEqual({ secret: "secret", response: "token", remoteip: "1.2.3.4" });
  for (const answer of [{ success: false }, { success: "true" }, {}, null, "success"]) {
    expect(await verifierWith({ respond: async () => Response.json(answer) }).verify("token")).toBe(false);
  }
});

it("refuses with 503 when Cloudflare can't be asked, and never logs the token or the secret", async () => {
  const failures = [
    async () => { throw new Error("network"); },
    async () => new Response("no", { status: 500 }),
    async () => new Response("not json"),
  ];
  for (const respond of failures) await expect(verifierWith({ respond }).verify("the-token")).rejects.toMatchObject({ code: "UNAVAILABLE", status: 503 });
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/the-token|secret"/);
});

it("a missing secret refuses every token without asking", async () => {
  const { fetcher, verify } = verifierWith({ respond: async () => Response.json({ success: true }), secretKey: "" });
  await expect(verify("token")).rejects.toMatchObject({ code: "UNAVAILABLE", status: 503 });
  expect(fetcher).not.toHaveBeenCalled();
});
