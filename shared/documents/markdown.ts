import { createMarkdownParser, defineComarkPlugin } from "comark";
import type { Node as ComarkNode } from "comark";
import { markdownItComponents } from "comark/plugins/components";
import taskList from "comark/plugins/task-list";
import { renderMarkdown } from "comark/render";

// The one Markdown parser and writer for document lessons (decision 0046, M17). The server's allowlist
// (server/features/courses/markdown.rules.ts) and the author's visual editor (app/features/documents/editor) both
// parse with these settings, so the editor sees exactly the tree the server checks, and both write Markdown the same
// way. Heavy (markdown-it and Comark): import it only where a parse is needed (a save, a preview, the editor page).
//
// Why the parser is set up this way (docs/spikes/markdown-documents.md):
// - Default plugins off: the `html` plugin would turn `<script>` into an element. Off, HTML stays text, as do
//   `{.class}` attributes, `:binding` props on plain Markdown and YAML frontmatter (`---` becomes a divider).
// - Components block-only: the inline rules would turn ordinary text like `arr[0]` or `:smile:` into components.
// - No auto-close: a save must not quietly close an open `**`.

const blockComponents = defineComarkPlugin(() => ({
  name: "components",
  markdownItPlugins: [
    (md: Parameters<typeof markdownItComponents>[0]) => {
      markdownItComponents(md);
      md.inline.ruler.disable(["comark_inline_component", "comark_inline_span"]);
    },
  ],
}));

const IMAGE_WIDTH = /^\{width="([^"{}\n]{1,20})"\}/;

/**
 * `{width="60"}` right after an image (decision 0063): the one attribute plain Markdown takes. Comark writes it this way;
 * its own rule stays off, as it would read `{.class}` and any other attribute too. The allowlist checks the value.
 */
const imageWidth = defineComarkPlugin(() => ({
  name: "image-width",
  markdownItPlugins: [
    (md: Parameters<typeof markdownItComponents>[0]) => {
      md.inline.ruler.push("image_width", (state, silent) => {
        const image = state.tokens.at(-1);
        if (silent || state.pending !== "" || image?.type !== "image" || image.attrGet("width") !== null) return false;
        const match = IMAGE_WIDTH.exec(state.src.slice(state.pos, state.posMax));
        if (!match) return false;
        image.attrSet("width", match[1]!);
        state.pos += match[0].length;
        return true;
      });
    },
  ],
}));

const CELL_BREAKS = /[ \t]*<br[ \t]*\/?>[ \t]*/gi;

/**
 * `<br>` in a table cell is a line break (decision 0081): a GFM cell is one line, so this is how Markdown says it. Only in
 * cells, and only as typed: `\<br>`, which is how Comark writes the words, and code stay text. HTML stays off.
 */
const cellBreaks = defineComarkPlugin(() => ({
  name: "cell-breaks",
  markdownItPlugins: [
    (md: Parameters<typeof markdownItComponents>[0]) => {
      md.core.ruler.after("inline", "cell_breaks", (state) => {
        for (const [index, token] of state.tokens.entries()) {
          const cell = state.tokens[index - 1]?.type;
          if (token.type !== "inline" || (cell !== "th_open" && cell !== "td_open") || !token.children) continue;
          token.children = token.children.flatMap((child) => {
            const lines = child.type === "text" ? child.content.split(CELL_BREAKS) : [];
            if (lines.length < 2) return [child];
            return lines.flatMap((words, at) => {
              const text = new state.Token("text", "", 0);
              text.content = words;
              return [...(at > 0 ? [new state.Token("hardbreak", "br", 0)] : []), ...(words === "" ? [] : [text])];
            });
          });
        }
      });
    },
  ],
}));

/** Marks the line breaks inside table cells, so they are written `<br>` and not as the two spaces of a paragraph's. */
function markCellBreaks(options: { node: ComarkNode; inCell: boolean }): ComarkNode {
  const { node, inCell } = options;
  if (typeof node === "string" || node[0] === null) return node;
  const [tag, props, ...children] = node;
  if (tag === "br" && inCell) return ["cell-break", {}];
  const inside = inCell || tag === "th" || tag === "td";
  return [tag, props, ...children.map((child) => markCellBreaks({ node: child, inCell: inside }))];
}

let parser: ReturnType<typeof createMarkdownParser> | undefined;

/** Parses document Markdown into Comark's tree (`[tag, props, ...children]`), with the settings above. */
export async function parseDocumentMarkdown(markdown: string) {
  parser ??= createMarkdownParser({ registerDefaultPlugins: false, autoClose: false, plugins: [blockComponents(), imageWidth(), cellBreaks(), taskList()] });
  return parser(markdown);
}

/** Writes a tree back to Markdown in the stored form: one newline at the end, and "" for an empty document. */
export async function writeDocumentMarkdown(nodes: ComarkNode[]) {
  if (nodes.length === 0) return "";
  const marked = nodes.map((node) => markCellBreaks({ node, inCell: false }));
  return `${(await renderMarkdown({ nodes: marked }, { components: { "cell-break": () => "<br>" } })).trimEnd()}\n`;
}
