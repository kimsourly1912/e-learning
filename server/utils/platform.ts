// Cloudflare bindings outside a request (scheduled tasks run with no event). Nitro's cloudflare_module entry
// keeps the Worker's env on globalThis.__env__, the same place NuxtHub reads D1 and R2 from.
// Undefined under `nuxt dev` and in tests.

export function getBinding<T>(name: string): T | undefined {
  const env = (globalThis as { __env__?: Record<string, unknown> }).__env__;
  return env?.[name] as T | undefined;
}
