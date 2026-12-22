// Which code each page's browser bundle carries, read from Nuxt's client manifest (M24, decision 0064). The visual
// editor, its highlighter and Mermaid are big and must load on demand; one static import in the wrong place would put
// them in every page. Pure: takes the manifest and the chunks' text. scripts/check-client-chunks.ts runs it on a build.

export interface ManifestChunk {
  file: string;
  isEntry?: boolean;
  imports?: string[];
}
export type ClientManifest = Record<string, ManifestChunk>;

/** Text each heavy library leaves in its chunk, also when minified. */
export const HEAVY_MARKERS = { TipTap: "ProseMirror", Shiki: "ShikiError", Mermaid: "UnknownDiagramError" } as const;

/** The app's entry, and every page and layout but the author's: what a learner's browser loads at once. */
function learnerRoots(manifest: ClientManifest) {
  return Object.keys(manifest).filter(
    (name) => manifest[name]!.isEntry || (/^(?:pages|layouts)\//.test(name) && !/^(?:pages\/author\/|layouts\/(?:author|lesson-editor)\.vue$)/.test(name)),
  );
}

/** The chunk and everything it imports statically (dynamic imports load later, on demand). */
function loadedWith(options: { manifest: ClientManifest; root: string }) {
  const { manifest, root } = options;
  const seen = new Set([root]);
  for (const name of seen) for (const next of manifest[name]?.imports ?? []) seen.add(next);
  return [...seen].flatMap((name) => manifest[name]?.file ?? []);
}

export interface CheckClientChunksOptions {
  manifest: ClientManifest;
  /** Every script of the build: its file name and text. */
  scripts: ReadonlyMap<string, string>;
}

/** What is wrong with the build; empty when learner pages carry none of the heavy libraries. */
export function checkClientChunks(options: CheckClientChunksOptions) {
  const { manifest, scripts } = options;
  const problems: string[] = [];
  const roots = learnerRoots(manifest);
  if (!roots.some((name) => manifest[name]!.isEntry)) problems.push("the manifest has no entry");
  if (!roots.some((name) => name.startsWith("pages/learn/"))) problems.push("the manifest has no learner lesson page");
  for (const [library, marker] of Object.entries(HEAVY_MARKERS)) {
    // A library renamed its error, or left the build: the check below would pass without looking at anything.
    if (![...scripts.values()].some((text) => text.includes(marker))) problems.push(`no script holds "${marker}", so ${library} can't be checked`);
    for (const root of roots) {
      const found = loadedWith({ manifest, root }).find((file) => scripts.get(file)?.includes(marker));
      if (found) problems.push(`${root} loads ${library} (${found})`);
    }
  }
  return problems;
}
