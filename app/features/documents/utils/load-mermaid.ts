/**
 * Loads Mermaid. `import.meta.client` is false when the server bundle is built, so the bundler drops the import and
 * Mermaid (about 1 MB of diagram code) never reaches the Worker.
 * d3-transition adds `.transition()` to d3's selections, which Mermaid calls when the pointer leaves a box. Mermaid gets
 * it only through `d3`, which is marked free of side effects, so the bundler drops it unless it is imported here.
 */
export async function loadMermaid() {
  if (!import.meta.client) throw new Error("Mermaid runs in the browser only");
  const [{ default: mermaid }] = await Promise.all([import("mermaid"), import("d3-transition")]);
  return mermaid;
}
