import type * as v from "valibot";
import type { DocumentProblemCode } from "#shared/documents";

// The shape of the block catalog (M17). Plain data only: no Vue, no TipTap, no server code. The server's allowlist,
// the Insert menu of the Markdown text box and the visual editor's schema and slash menu all read it.

/** One prop (Markdown attribute) of an element. */
export interface BlockProp {
  /** The value check. The server keeps the prop only when it passes (or when a server-only check replaces it). */
  schema: v.GenericSchema;
  /** The problem a failing value gives. Default ATTRIBUTE_INVALID. */
  invalid?: DocumentProblemCode;
  /** Shown in the editor's props form. A prop without a label is written by the parser, never by the author. */
  label?: string;
}

/**
 * One element (tag) of the Comark tree, as the allowlist knows it. Each tag belongs to exactly one block.
 * Text is allowed inside an element unless `noChildren` or `noText` says otherwise.
 */
export interface BlockElement {
  tag: string;
  props?: Record<string, BlockProp>;
  /** Props that must be there. */
  required?: readonly string[];
  /** The only element tags allowed as children. */
  children?: readonly string[];
  noChildren?: boolean;
  /** Holds only the elements in `children`, no loose text (tabs, code groups). */
  noText?: boolean;
  /** The only parents this element may sit in. */
  parents?: readonly string[];
  /** The visual editor's node for a component (camelCase: TipTap content expressions don't take hyphens). */
  node?: string;
}

/** What the author can add from the slash menu (and, with `textMenu`, the Insert menu of the Markdown text box). */
export interface BlockInsert {
  /** A lucide icon name (`i-lucide-...`); add new ones to the icon list in nuxt.config.ts. */
  icon: string;
  /** Extra words the slash menu matches, besides the label. */
  keywords: readonly string[];
  /** Markdown the menu inserts. Ends with a newline. Passes the allowlist unchanged. None: the block needs an upload. */
  snippet?: string;
  /** Also offered by the Markdown text box's Insert menu. */
  textMenu?: boolean;
}

export interface DocumentBlock {
  /** Stable id: the slash menu and the Insert menu use it. */
  id: string;
  label: string;
  /** block: Markdown block. inline: text marks and inline nodes. component: a `::name` block. */
  kind: "block" | "inline" | "component";
  /** The tags this block owns. Empty only for a variant of another block. */
  elements: readonly BlockElement[];
  /**
   * The day the block joined the public lesson format (M18, decision 0052), for a block added after lesson/v1 began
   * (2026-12-18). Left out: in v1 from the start. The manifest lists it so agents know what is new.
   */
  added?: string;
  /** This block is another block with set props (a diagram is a code block in `mermaid`). */
  variantOf?: string;
  insert?: BlockInsert;
}
