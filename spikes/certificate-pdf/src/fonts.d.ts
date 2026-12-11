// Wrangler bundles .ttf files as binary data (see "rules" in wrangler.jsonc).
declare module "*.ttf" {
  const data: ArrayBuffer;
  export default data;
}
