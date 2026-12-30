// Nitro ships its cloudflare_module entry without types that resolve here. Only what server/worker-entry.ts calls: the
// other handlers (scheduled, ...) are passed on as they are.
declare module "nitropack/presets/cloudflare/runtime/cloudflare-module" {
  interface NitroWorkerEntry {
    fetch: (request: Request, env: unknown, context: unknown) => Promise<Response>;
  }
  const entry: NitroWorkerEntry;
  export default entry;
}
