import { Node, getSchema, mergeAttributes } from "@tiptap/core";
import type { AnyExtension, Attributes, NodeViewRenderer } from "@tiptap/core";
import Blockquote from "@tiptap/extension-blockquote";
import Bold from "@tiptap/extension-bold";
import Code from "@tiptap/extension-code";
import CodeBlock from "@tiptap/extension-code-block";
import Heading from "@tiptap/extension-heading";
import HorizontalRule from "@tiptap/extension-horizontal-rule";
import Image from "@tiptap/extension-image";
import Italic from "@tiptap/extension-italic";
import Link from "@tiptap/extension-link";
import { BulletList, ListItem, OrderedList } from "@tiptap/extension-list";
import Strike from "@tiptap/extension-strike";
import { TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import type { Schema } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import { IMAGE_WIDTH_PATTERN, isAllowedLinkHref } from "#shared/documents";
import { DOCUMENT_ELEMENTS } from "#shared/documents/blocks";
import type { BlockElement } from "#shared/documents/blocks";
import { TABLE_FILL_CLASSES } from "#shared/documents/table-classes";
import { isTableColor, readTableDropdowns, readTableWidths, writeTableDropdowns } from "#shared/documents/table-look";
import type { TableColor, TableOption } from "#shared/documents/table-look";
import { DocumentTable } from "./table-commands";

// The visual editor's document schema (M17, decision 0051), built from the block catalog: plain TipTap extensions, no
// Vue node views (part B adds those). Only what the allowlist keeps has a node or mark, so the editor can't hold
// something a save would refuse or lose (no underline, headings 2 to 4 only).
//
// UEditor (Nuxt UI) always adds doc, paragraph, text and hardBreak (and undo) through its own StarterKit, even with
// `:starter-kit="false"`. So `documentExtensions()` is everything else, and the editor page uses
// `<UEditor :starter-kit="false" :image="false" :mention="false" :extensions="documentExtensions()">`.
// `documentSchema()` is that same schema, built here without Vue, for the converters' checks and tests.

/** How a node is drawn in the browser: a Vue node view per node name (the editor page supplies them; tests need none). */
export type NodeViews = Readonly<Record<string, NodeViewRenderer>>;

export interface DocumentExtensionsOptions {
  views?: NodeViews;
}

interface DrawnOptions<T extends AnyExtension> {
  extension: T;
  name: string;
  views: NodeViews | undefined;
}

/** Adds the node's own view when the page has one; the node's schema doesn't change. */
function drawn<T extends AnyExtension>(options: DrawnOptions<T>): T {
  const { extension, name, views } = options;
  const view = views?.[name];
  return (view ? (extension as unknown as { extend: (config: object) => T }).extend({ addNodeView: () => view }) : extension) as T;
}

/** Comark element tags with a hand-written node (the rest of the catalog's components get a generated one). */
export const MARKDOWN_NODE_NAMES: Readonly<Record<string, string>> = { pre: "codeBlock" };

function catalogElement(tag: string): BlockElement {
  const element = DOCUMENT_ELEMENTS.get(tag);
  if (!element) throw new Error(`No catalog element ${tag}`);
  return element;
}

interface DataAttributeOptions {
  name: string;
  fallback?: unknown;
}

/** A plain attribute, kept in the JSON and shown as `data-<name>` in the editor's HTML. */
function dataAttribute(options: DataAttributeOptions): Attributes[string] {
  const { name, fallback = null } = options;
  return {
    default: fallback,
    parseHTML: (element) => element.getAttribute(`data-${name}`),
    renderHTML: (attributes) => (attributes[name] == null ? {} : { [`data-${name}`]: String(attributes[name]) }),
  };
}

/** Lists remember whether Comark wrote their items' text without paragraphs (a tight list), so a save writes it back. */
const tightAttribute = {
  tight: {
    default: true,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-tight") !== "false",
    renderHTML: (attributes: Record<string, unknown>) => (attributes.tight ? {} : { "data-tight": "false" }),
  },
};

/** A list item is a task item when `checked` is true or false; null is a plain item. Task items mix with plain ones. */
const DocumentListItem = ListItem.extend({
  addAttributes() {
    return {
      checked: {
        default: null,
        keepOnSplit: false,
        parseHTML: (element: HTMLElement) => {
          const value = element.getAttribute("data-checked");
          return value === null ? null : value === "true";
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.checked === null ? {} : { "data-checked": String(attributes.checked) },
      },
    };
  },
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // Enter in a task item starts a new, unticked task item (an empty one ends the list, as for any item).
      Enter: () => {
        const { $from } = this.editor.state.selection;
        for (let depth = $from.depth; depth > 0; depth--) {
          const item = $from.node(depth);
          if (item.type.name !== this.name) continue;
          return this.editor.commands.splitListItem(this.name, item.attrs.checked === null ? {} : { checked: false });
        }
        return false;
      },
    };
  },
});

/**
 * A block the editor can't edit (decision 0053): the parsed Markdown it came from (`nodes`, Comark's tree), kept
 * exactly and saved as it is, with the reason. The author can move or delete it, not change it.
 */
const LockedBlock = Node.create({
  name: "lockedBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { nodes: { default: [], rendered: false }, reason: { default: "", rendered: false } };
  },
  parseHTML() {
    return [{ tag: "div[data-locked-block]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-locked-block": "" })];
  },
});

/**
 * The box a picture starts as (decision 0061): where it goes while the author picks a file and it is sent. It has no
 * Markdown form: a save leaves it out, and a copy of it isn't pasted (no parse rule).
 */
const ImageUpload = Node.create({
  name: "imageUpload",
  group: "block",
  atom: true,
  // The block handle moves it. Draggable itself, a drag that selects text in its fields would pick the card up.
  draggable: false,
  selectable: true,
  addAttributes() {
    return { id: { default: "", rendered: false } };
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-image-upload": "" })];
  },
});

/** The width is ours (percent of the text): a pasted picture's `width` in pixels isn't read. */
const DocumentImage = Image.extend({
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: null },
      title: { default: null },
      width: {
        ...dataAttribute({ name: "width" }),
        parseHTML: (element: HTMLElement) => {
          const width = element.getAttribute("data-width") ?? "";
          return IMAGE_WIDTH_PATTERN.test(width) ? width : null;
        },
      },
    };
  },
});

interface CheckedAttributeOptions<T> {
  name: string;
  read: (value: string) => T | null;
  write?: (value: T) => string;
  /** A class for the value, besides its data attribute. */
  look?: (value: T) => string;
}

/** An attribute kept as `data-<name>`, read back (from a paste) only when it is a value a save would take. */
function checkedAttribute<T>(options: CheckedAttributeOptions<T>): Attributes[string] {
  const { name, read, write = String, look } = options;
  return {
    default: null,
    parseHTML: (element) => {
      const value = element.getAttribute(`data-${name}`);
      return value === null ? null : read(value);
    },
    renderHTML: (attributes) => {
      const value = attributes[name] as T | null;
      return value == null ? {} : { [`data-${name}`]: write(value), ...(look ? { class: look(value) } : {}) };
    },
  };
}

/**
 * Table cells hold one paragraph (GFM: inline marks only), their column's alignment and width, and their own colour. A
 * column's dropdown options are on its header cell. table-commands.ts keeps all of this in order.
 */
function documentCell(base: typeof TableCell | typeof TableHeader) {
  return base.extend({
    content: "paragraph",
    addAttributes() {
      return {
        ...this.parent?.(),
        align: dataAttribute({ name: "align" }),
        // TipTap's own width isn't read: ours is `width`, which every column of a table has, or none.
        colwidth: { default: null, rendered: false, parseHTML: () => null },
        width: checkedAttribute<number>({ name: "width", read: (value) => readTableWidths(value)?.[0] ?? null }),
        fill: checkedAttribute<TableColor>({ name: "fill", read: (value) => (isTableColor(value) ? value : null), look: (color) => TABLE_FILL_CLASSES[color] }),
        // In the clipboard, as a save writes the options of a first column.
        options: checkedAttribute<TableOption[]>({
          name: "options",
          read: (value) => readTableDropdowns(value)?.[0]?.options ?? null,
          write: (choices) => writeTableDropdowns([{ column: 1, options: choices }]),
        }),
      };
    },
  });
}

/** A fenced code block: language, `[filename]` and `{1,3}` line highlights, as the allowlist keeps them. */
const DocumentCodeBlock = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      filename: dataAttribute({ name: "filename" }),
      highlights: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const value = element.getAttribute("data-highlights");
          return value ? value.split(",").map(Number) : null;
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          Array.isArray(attributes.highlights) ? { "data-highlights": attributes.highlights.join(",") } : {},
      },
    };
  },
}).configure({ defaultLanguage: null });

function nodeName(tag: string) {
  return catalogElement(tag).node ?? MARKDOWN_NODE_NAMES[tag] ?? tag;
}

interface ComponentNodeOptions {
  element: BlockElement & { node: string };
  views: NodeViews | undefined;
}

/** One node per catalog component (note, tabs, video-embed, ...): its props become attributes, its children content. */
function componentNode(options: ComponentNodeOptions) {
  const { element, views } = options;
  const name = element.node;
  const leaf = element.noChildren === true;
  const content = leaf ? undefined : element.children ? `(${element.children.map(nodeName).join(" | ")})*` : "block+";
  return drawn({
    extension: Node.create({
    name,
    group: element.parents ? undefined : "block",
    content,
    atom: leaf,
    defining: true,
    isolating: true,
    draggable: !element.parents,
    addAttributes() {
      return Object.fromEntries(Object.keys(element.props ?? {}).map((key) => [key, dataAttribute({ name: key })]));
    },
    parseHTML() {
      return [{ tag: `div[data-type="${name}"]` }];
    },
    renderHTML({ HTMLAttributes }) {
      const attributes = mergeAttributes({ "data-type": name }, HTMLAttributes);
      return leaf ? ["div", attributes] : ["div", attributes, 0];
    },
  }),
    name,
    views,
  });
}

/** The catalog elements drawn by a generated component node, in catalog order. */
export function componentElements() {
  return [...DOCUMENT_ELEMENTS.values()].filter((element): element is BlockElement & { node: string } => element.node !== undefined);
}

/** Every node and mark of the document schema except the four UEditor always adds (see the file comment). */
export function documentExtensions(options: DocumentExtensionsOptions = {}): AnyExtension[] {
  const { views } = options;
  return [
    Heading.configure({ levels: [2, 3, 4] }),
    Bold,
    Italic,
    Strike,
    // As UEditor sets it: code may sit inside bold or a link (`**`x`**`, [`x`](url)); only code can't hold code.
    Code.extend({ excludes: "code" }),
    Link.configure({
      openOnClick: false,
      autolink: false,
      isAllowedUri: (url) => isAllowedLinkHref(url),
    }),
    Blockquote,
    HorizontalRule,
    BulletList.extend({
      addAttributes() {
        return { ...this.parent?.(), ...tightAttribute };
      },
    }),
    OrderedList.extend({
      addAttributes() {
        return { ...this.parent?.(), ...tightAttribute };
      },
    }),
    drawn({ extension: DocumentListItem, name: "listItem", views }),
    drawn({ extension: DocumentCodeBlock, name: "codeBlock", views }),
    // Inline, as Markdown has it: an image sits in a paragraph, a list item or a table cell, with or without text.
    drawn({ extension: DocumentImage, name: "image", views }).configure({ inline: true, allowBase64: false }),
    drawn({ extension: DocumentTable, name: "table", views }).configure({ resizable: false }),
    TableRow,
    documentCell(TableHeader),
    documentCell(TableCell),
    ...componentElements().map((element) => componentNode({ element, views })),
    drawn({ extension: LockedBlock, name: "lockedBlock", views }),
    drawn({ extension: ImageUpload, name: "imageUpload", views }),
  ];
}

/** What UEditor adds itself with `:starter-kit="false"` (its own settings, copied from Nuxt UI 4.13.1's Editor.vue). */
export function editorCoreExtensions() {
  return StarterKit.configure({
    blockquote: false,
    bold: false,
    bulletList: false,
    code: false,
    codeBlock: false,
    dropcursor: false,
    gapcursor: false,
    heading: false,
    horizontalRule: false,
    italic: false,
    listItem: false,
    listKeymap: false,
    link: false,
    orderedList: false,
    strike: false,
    underline: false,
    trailingNode: false,
  });
}

let schema: Schema | undefined;

/** The editor's schema, built without a browser. */
export function documentSchema() {
  schema ??= getSchema([editorCoreExtensions(), ...documentExtensions()]);
  return schema;
}
