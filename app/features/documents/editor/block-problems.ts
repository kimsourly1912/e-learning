import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { invalidFields, nodeTag } from "./block-fields";

// Server problems and save-check refusals, shown on their block (M17). A server problem carries the element's tag and
// maybe a detail, not a position, so it is placed on the blocks of that tag; when several share the tag, on those whose
// own props already fail the catalog's check, else on all of them (the server checks more than the catalog does, like
// a video id for its provider). A save-check refusal names its top-level block by number. What can't be placed stays
// in the list under the editor. A decoration carries the messages: node views read them, plain blocks get an outline.

export interface EditorProblem {
  message: string;
  /** The tag the server named (`video-embed`, `img`, `pre`, `a`, `h2`...). */
  element?: string;
  /** The 1-based top-level block a save check named. */
  block?: number;
}

export interface BlockProblems {
  from: number;
  to: number;
  messages: string[];
}

export interface LocatedProblems {
  located: BlockProblems[];
  /** Messages with no block of their own. */
  unplaced: string[];
}

const HEADING_TAG = /^h([2-4])$/;
const LIST_TAGS: Record<string, string> = { ul: "bulletList", ol: "orderedList", li: "listItem" };
const TABLE_TAGS: Record<string, string> = { table: "table", thead: "table", tbody: "table", tr: "tableRow", th: "tableHeader", td: "tableCell" };

/** Does this node (or, for a link or inline code, a text inside it) stand for the tag? */
function matchesTag(options: { node: ProseMirrorNode; tag: string }) {
  const { node, tag } = options;
  const heading = HEADING_TAG.exec(tag);
  if (heading) return node.type.name === "heading" && node.attrs.level === Number(heading[1]);
  const listName = LIST_TAGS[tag];
  if (listName) return node.type.name === listName;
  const tableName = TABLE_TAGS[tag];
  if (tableName) return node.type.name === tableName;
  if (tag === "a" || tag === "code") {
    const mark = tag === "a" ? "link" : "code";
    return node.isTextblock && node.content.content.some((child) => child.marks.some((candidate) => candidate.type.name === mark));
  }
  if (tag === "p") return node.type.name === "paragraph";
  if (tag === "blockquote") return node.type.name === "blockquote";
  if (tag === "hr") return node.type.name === "horizontalRule";
  if (tag === "input") return node.type.name === "listItem" && node.attrs.checked !== null;
  const name = nodeTag(node.type.name);
  return name === tag;
}

function add(options: { map: Map<number, BlockProblems>; from: number; node: ProseMirrorNode; message: string }) {
  const { map, from, node, message } = options;
  const entry = map.get(from) ?? { from, to: from + node.nodeSize, messages: [] };
  if (!entry.messages.includes(message)) entry.messages.push(message);
  map.set(from, entry);
}

/** Places the problems on the document's blocks. */
export function locateProblems(options: { doc: ProseMirrorNode; problems: EditorProblem[] }): LocatedProblems {
  const { doc, problems } = options;
  const map = new Map<number, BlockProblems>();
  const unplaced: string[] = [];
  for (const problem of problems) {
    if (problem.block !== undefined) {
      const index = problem.block - 1;
      if (index >= 0 && index < doc.childCount) {
        let from = 0;
        for (let at = 0; at < index; at += 1) from += doc.child(at).nodeSize;
        add({ map, from, node: doc.child(index), message: problem.message });
        continue;
      }
    } else if (problem.element) {
      const tag = problem.element;
      const candidates: { from: number; node: ProseMirrorNode }[] = [];
      doc.descendants((node, from) => {
        if (matchesTag({ node, tag })) candidates.push({ from, node });
        return true;
      });
      const failing = candidates.filter(({ node }) => invalidFields({ node: node.type.name, attrs: node.attrs }).length > 0);
      const targets = failing.length > 0 ? failing : candidates;
      if (targets.length > 0) {
        for (const target of targets) add({ map, ...target, message: problem.message });
        continue;
      }
    }
    unplaced.push(problem.message);
  }
  return { located: [...map.values()].sort((a, b) => a.from - b.from), unplaced };
}

/** The messages a node view reads from the decorations ProseMirror hands it. */
export function problemsOf(decorations: readonly { spec?: { problems?: string[] } }[] | undefined) {
  return (decorations ?? []).flatMap((decoration) => decoration.spec?.problems ?? []);
}

const key = new PluginKey<DecorationSet>("blockProblems");
const OUTLINE = "outline outline-2 outline-offset-2 outline-error";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    blockProblems: {
      /** Shows problems on their blocks; an empty list clears them. */
      setBlockProblems: (blocks: BlockProblems[]) => ReturnType;
    };
  }
}

/** Whether any block from `from` up to `to` has a problem shown on it: a hidden tab says so on its tab. */
export function hasProblems(options: { state: EditorState; from: number; to: number }) {
  const { state, from, to } = options;
  return key.getState(state)?.find(from, to).some((found) => found.from >= from && found.to <= to) === true;
}

/** Keeps the problems as node decorations, moved along as the author types. Never changes the document. */
export const BlockProblemsExtension = Extension.create({
  name: "blockProblems",
  addCommands() {
    return {
      setBlockProblems:
        (blocks) =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(key, blocks));
          return true;
        },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const blocks = tr.getMeta(key) as BlockProblems[] | undefined;
            if (blocks) {
              return DecorationSet.create(
                tr.doc,
                blocks.map((block) => Decoration.node(block.from, block.to, { class: OUTLINE, "data-has-problem": "true" }, { problems: block.messages })),
              );
            }
            return set.map(tr.mapping, tr.doc);
          },
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ];
  },
});
