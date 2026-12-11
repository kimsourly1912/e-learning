// @ts-check
import withNuxt from "./.nuxt/eslint.config.mjs";

export default withNuxt({
  ignores: ["spikes/**/.wrangler/**", "spikes/**/dist/**"],
});
