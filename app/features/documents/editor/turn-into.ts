import { Extension } from "@tiptap/core";
import type { Editor, JSONContent } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode, ResolvedPos, Schema } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { Transform, canJoin } from "@tiptap/pm/transform";
import { INSERTABLE_BLOCKS } from "#shared/documents/blocks";
import type { InsertGroup } from "#shared/documents/blocks";
import { topLevelBlockAt } from "./block-moves";
import { normalizeDocument } from "./normalize-document";
import { tiptapToComark } from "./tiptap-to-comark";

// Turning a block into another kind (M25, decision 0065): text, a heading, a list, a quote or a callout. The targets are
// the catalog's own blocks. A turn never loses words, and one that the schema or Markdown can't hold is refused with the
// document untouched. `can()` and the command build the same result, so the menu never offers a turn that fails.

/** The catalog's groups whose blocks hold plain text, so one can become another. */
const TARGET_GROUPS: ReadonlySet<InsertGroup> = new Set<InsertGroup>(["text", "list", "callout"]);

export interface TurnIntoTarget {
  /** The catalog block's id: what `turnInto` takes. */
  id: string;
  group: InsertGroup;
  label: string;
  icon: string;
}

/** Every target, in catalog order. */
export const TURN_INTO_TARGETS: readonly TurnIntoTarget[] = INSERTABLE_BLOCKS.flatMap((block) => {
  const { group, icon } = block.insert!;
  return TARGET_GROUPS.has(group) ? [{ id: block.id, group, label: block.label, icon }] : [];
});

const CALLOUT_NODES: ReadonlyMap<string, string> = new Map(
  INSERTABLE_BLOCKS.flatMap((block) => (block.insert!.group === "callout" ? [[block.id, block.elements[0]!.node!] as const] : [])),
);
/** Blocks drawn around other blocks, by target id: turning into one keeps what is inside. */
const WRAPPERS: ReadonlyMap<string, string> = new Map([["quote", "blockquote"], ...CALLOUT_NODES]);
const WRAPPER_NODES: ReadonlySet<string> = new Set(WRAPPERS.values());
const HEADING_LEVELS: ReadonlyMap<string, number> = new Map([["heading-2", 2], ["heading-3", 3], ["heading-4", 4]]);
const LIST_TARGETS: readonly string[] = ["bullet-list", "numbered-list", "task-list"];
const LISTS: ReadonlySet<string> = new Set(["bulletList", "orderedList"]);

function childrenOf(node: ProseMirrorNode) {
  return [...node.children];
}

function isList(node: ProseMirrorNode) {
  return LISTS.has(node.type.name);
}

function isText(node: ProseMirrorNode) {
  return node.type.name === "paragraph" || node.type.name === "heading";
}

/** A paragraph that is only a picture: an image block to the author, not text. */
function isPicture(node: ProseMirrorNode) {
  const children = childrenOf(node);
  return isText(node) && node.textContent.trim() === "" && children.some((child) => child.type.name === "image");
}

/** The target the block already is, if any. A list that mixes tasks and plain items is neither of the two. */
function currentTarget(node: ProseMirrorNode) {
  const name = node.type.name;
  if (name === "paragraph") return "paragraph";
  if (name === "heading") return `heading-${node.attrs.level}`;
  if (name === "orderedList") return "numbered-list";
  if (name === "bulletList") {
    const tasks = childrenOf(node).filter((item) => item.attrs.checked !== null).length;
    if (tasks === 0) return "bullet-list";
    return tasks === node.childCount ? "task-list" : null;
  }
  return [...WRAPPERS].find(([, wrapper]) => wrapper === name)?.[0] ?? null;
}

/** A list's lines without the list: every item's blocks, nested lists' too, in order. */
function withoutList(node: ProseMirrorNode): ProseMirrorNode[] {
  return isList(node) ? childrenOf(node).flatMap((item) => childrenOf(item).flatMap(withoutList)) : [node];
}

/**
 * A heading is one line in Markdown. A soft line break (a newline inside a paragraph) is shown as a space already, so it
 * becomes one. A hard break shows as a second line, so `toHeading` refuses it.
 */
function headingContent(options: { schema: Schema; node: ProseMirrorNode }) {
  const { schema, node } = options;
  return childrenOf(node).map((child) => (child.isText ? schema.text(child.text!.replace(/\n/g, " "), child.marks) : child));
}

interface BuildOptions {
  node: ProseMirrorNode;
  target: string;
}

function toText(node: ProseMirrorNode) {
  if (isText(node)) return [node.type.schema.nodes.paragraph!.create(null, node.content)];
  return isList(node) ? withoutList(node) : childrenOf(node);
}

/** Only one line of text can become a heading: more would have to be joined or left out. */
function toHeading(options: BuildOptions) {
  const { node, target } = options;
  const { schema } = node.type;
  const [line, ...others] = isText(node) ? [node] : toText(node);
  if (!line || others.length > 0 || !isText(line) || isPicture(line)) return null;
  if (childrenOf(line).some((child) => child.type.name === "hardBreak")) return null;
  return [schema.nodes.heading!.create({ level: HEADING_LEVELS.get(target)! }, headingContent({ schema, node: line }))];
}

/** Text becomes one item per line, and a list keeps its items. Anything else in a quote or a callout can't start an item. */
function toList(options: BuildOptions) {
  const { node, target } = options;
  const { nodes } = node.type.schema;
  const checkedOf = (item?: ProseMirrorNode) => (target === "task-list" ? (item?.attrs.checked ?? false) : null);
  const sources = isText(node) || isList(node) ? [node] : childrenOf(node);
  const items: ProseMirrorNode[] = [];
  for (const source of sources) {
    if (isList(source)) items.push(...childrenOf(source).map((item) => item.type.create({ ...item.attrs, checked: checkedOf(item) }, item.content)));
    else if (isText(source)) items.push(nodes.listItem!.create({ checked: checkedOf() }, nodes.paragraph!.create(null, source.content)));
    else return null;
  }
  // Markdown can't hold a task in a list with space between its items.
  const tight = target === "task-list" || sources.every((source) => !isList(source) || source.attrs.tight !== false);
  return [nodes[target === "numbered-list" ? "orderedList" : "bulletList"]!.create({ tight }, items)];
}

/** The blocks that take the block's place, or null when it can't become the target. */
function turned(options: BuildOptions): ProseMirrorNode[] | null {
  const { node, target } = options;
  if (!(isText(node) || isList(node) || WRAPPER_NODES.has(node.type.name)) || isPicture(node) || currentTarget(node) === target) return null;
  if (target === "paragraph") return toText(node);
  if (HEADING_LEVELS.has(target)) return toHeading(options);
  const wrapper = WRAPPERS.get(target);
  if (wrapper) return [node.type.schema.nodes[wrapper]!.create(null, WRAPPER_NODES.has(node.type.name) ? node.content : node)];
  return LIST_TARGETS.includes(target) ? toList(options) : null;
}

/** What Markdown can't hold in the top-level blocks between two positions. */
function markdownProblems(options: { doc: ProseMirrorNode; from: number; to: number }) {
  const { doc, from, to } = options;
  const content: JSONContent[] = [];
  doc.forEach((node, offset) => {
    if (offset < to && offset + node.nodeSize > from) content.push(node.toJSON() as JSONContent);
  });
  return tiptapToComark({ doc: normalizeDocument({ doc: { type: "doc", content } }) }).problems;
}

/** Two lists of one kind in a row are one list in Markdown, so they become one here. */
function joinLists(options: { transform: Transform; at: number }) {
  const { transform, at } = options;
  const { nodeBefore, nodeAfter } = transform.doc.resolve(at);
  if (!nodeBefore || !nodeAfter || !isList(nodeBefore) || nodeBefore.type !== nodeAfter.type || !canJoin(transform.doc, at)) return;
  const start = at - nodeBefore.nodeSize;
  const tight = nodeBefore.attrs.tight !== false && nodeAfter.attrs.tight !== false;
  transform.join(at).setNodeAttribute(start, "tight", tight);
}

function insideListItem($pos: ResolvedPos) {
  return Array.from({ length: $pos.depth }, (_, depth) => $pos.node(depth + 1)).some((node) => node.type.name === "listItem");
}

interface TurnOptions extends Omit<BuildOptions, "node"> {
  doc: ProseMirrorNode;
  /** Where the block starts (a node's position, as the drag handle gives it). */
  pos: number;
}

/** The steps that turn the block at `pos` into the target, or null when that is refused. */
function turnSteps(options: TurnOptions) {
  const { doc, pos, target } = options;
  const node = pos >= 0 && pos < doc.content.size ? doc.nodeAt(pos) : null;
  const blocks = node && turned({ node, target });
  if (!node || !blocks || blocks.length === 0) return null;
  const $pos = doc.resolve(pos);
  // The schema lets a list item hold a heading, a quote or a callout, but Markdown doesn't always read one back there.
  if (insideListItem($pos) && !["paragraph", ...LIST_TARGETS].includes(target)) return null;
  const content = Fragment.from(blocks);
  if (!$pos.parent.canReplace($pos.index(), $pos.index() + 1, content)) return null;

  const end = pos + node.nodeSize;
  const transform = new Transform(doc);
  transform.replaceWith(pos, end, content);
  joinLists({ transform, at: pos + content.size });
  joinLists({ transform, at: pos });

  // The schema allows more than Markdown does (a task item with two paragraphs): such a lesson couldn't be saved.
  const before = new Set(markdownProblems({ doc, from: pos, to: end }));
  const after = markdownProblems({ doc: transform.doc, from: pos, to: pos + content.size });
  return after.some((problem) => !before.has(problem)) ? null : transform;
}

/** The place in the text, as the n-th text block from `pos` and the offset in it: a turn changes neither. */
function placeInText(options: { doc: ProseMirrorNode; pos: number; at: number }) {
  const { doc, pos, at } = options;
  let line = -1;
  let offset = 0;
  doc.nodesBetween(pos, at, (node, start) => {
    if (node.isTextblock && start >= pos) {
      line += 1;
      offset = Math.max(0, at - start - 1);
    }
    return !node.isTextblock;
  });
  return { line: Math.max(line, 0), offset };
}

function positionOf(options: { doc: ProseMirrorNode; pos: number; line: number; offset: number }) {
  const { doc, pos, line, offset } = options;
  let seen = -1;
  let found: number | undefined;
  doc.nodesBetween(pos, doc.content.size, (node, start) => {
    if (found !== undefined) return false;
    if (node.isTextblock && start >= pos) {
      seen += 1;
      if (seen === line) found = start + 1 + Math.min(offset, node.content.size);
    }
    return !node.isTextblock;
  });
  return found;
}

export interface TurnIntoOptions {
  /** A target's id (`TURN_INTO_TARGETS`). */
  target: string;
  /** Where the block starts; by default the top-level block with the cursor. */
  pos?: number;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    turnInto: {
      /** Turns the block at `pos` into a target; false, and nothing changed, when that is refused. */
      turnInto: (options: TurnIntoOptions) => ReturnType;
    };
  }
}

export const TurnIntoExtension = Extension.create({
  name: "turnInto",
  addCommands() {
    return {
      turnInto:
        (options) =>
        ({ tr, dispatch }) => {
          const { target } = options;
          const { doc, selection } = tr;
          const pos = options.pos ?? topLevelBlockAt({ selection });
          const transform = turnSteps({ doc, pos, target });
          if (!transform) return false;
          if (!dispatch) return true;

          const inside = selection.from >= pos && selection.to <= pos + doc.nodeAt(pos)!.nodeSize;
          const places = [selection.anchor, selection.head].map((at) => placeInText({ doc, pos, at }));
          // An undo step of its own: undo would take back what was typed just before, too.
          closeHistory(tr);
          for (const step of transform.steps) tr.step(step);
          if (inside) {
            // A list joined to the one above starts inside it now; the first step's own position is where the turn begins.
            const start = transform.mapping.slice(1).map(pos, 1);
            const [anchor, head] = places.map((place) => positionOf({ doc: tr.doc, pos: start, ...place }));
            if (anchor !== undefined && head !== undefined) tr.setSelection(TextSelection.create(tr.doc, anchor, head));
          }
          tr.scrollIntoView();
          return true;
        },
    };
  },
});

/** The targets the block at `pos` can become now, for a menu: never the one it already is, none for a block that can't turn. */
export function turnIntoTargets(options: { editor: Editor; pos?: number }): TurnIntoTarget[] {
  const { editor, pos } = options;
  const can = editor.can();
  return TURN_INTO_TARGETS.filter((target) => can.turnInto({ target: target.id, pos }));
}
