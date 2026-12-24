import { beforeAll, describe, expect, it } from "vitest";

// The route rules in nuxt.config.ts that no e2e run can see: e2e runs the staging build, which sends `noindex` on
// every response, so a rule that adds `noindex` in production only shows here.

interface RouteRule {
  redirect?: string;
  ssr?: boolean;
  headers?: Record<string, string>;
}

let routeRules: Record<string, RouteRule>;

beforeAll(async () => {
  // nuxt.config.ts calls Nuxt's global defineNuxtConfig, which only exists inside Nuxt: here it returns the object.
  (globalThis as unknown as { defineNuxtConfig: (config: unknown) => unknown }).defineNuxtConfig = (config) => config;
  ({ routeRules } = (await import("../../nuxt.config")).default as unknown as { routeRules: Record<string, RouteRule> });
});

describe("route rules", () => {
  it("send noindex on every player and exam address, in production too", () => {
    expect(routeRules["/learn/**"]).toEqual({ ssr: false, headers: { "x-robots-tag": "noindex" } });
  });

  it("leave the course and public lesson pages indexable, cached a minute by browsers", () => {
    expect(routeRules["/courses/**"]?.headers).toEqual({ "cache-control": "public, max-age=60" });
    expect(routeRules["/courses/**"]?.ssr).not.toBe(false);
  });

  it("sends the address in the admin's email to the requests, and leaves one request's page alone", () => {
    expect(routeRules["/admin/applications"]).toEqual({ redirect: "/admin/authors?view=requests" });
    expect(routeRules["/admin/applications/**"]).toBeUndefined();
  });

  it("leaves the docs pages indexable, cached a minute by browsers", () => {
    for (const path of ["/docs", "/docs/**"]) expect(routeRules[path], path).toEqual({ headers: { "cache-control": "public, max-age=60" } });
  });
});
