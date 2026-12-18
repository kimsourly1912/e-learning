import * as v from "valibot";
import { DOCUMENT_ELEMENTS } from "#shared/documents/blocks";
import type { BlockElement } from "#shared/documents/blocks";
import { MARKDOWN_NODE_NAMES, componentElements } from "./extensions";

// The generic props form of the visual editor (M17, decision 0051): every field comes from the block catalog's props
// (`label` and `schema`), so a new block or prop needs no editor code. Only props with a `label` are shown: the others
// are written by the parser, never by the author. A TipTap attribute has the prop's name.

/** The element tag a TipTap node stands for (a component's tag, `pre` for the code block, `img` for the image). */
export function nodeTag(nodeName: string) {
  const component = componentElements().find((element) => element.node === nodeName);
  if (component) return component.tag;
  const markdown = Object.entries(MARKDOWN_NODE_NAMES).find(([, name]) => name === nodeName)?.[0];
  if (markdown) return markdown;
  return nodeName === "image" ? "img" : undefined;
}

function nodeElement(nodeName: string): BlockElement | undefined {
  const tag = nodeTag(nodeName);
  return tag ? DOCUMENT_ELEMENTS.get(tag) : undefined;
}

export type BlockFieldKind = "text" | "choice" | "lines";

export interface BlockField {
  key: string;
  label: string;
  kind: BlockFieldKind;
  /** The allowed values of a choice (a picklist). */
  options: readonly string[];
  required: boolean;
}

function fieldKind(schema: v.GenericSchema): BlockFieldKind {
  if (schema.type === "picklist") return "choice";
  if (schema.type === "array") return "lines";
  return "text";
}

/** The fields the author can set on a node, in catalog order. Empty for a node with none (a paragraph, a note). */
export function blockFields(nodeName: string): BlockField[] {
  const element = nodeElement(nodeName);
  if (!element?.props) return [];
  return Object.entries(element.props)
    .filter(([, prop]) => prop.label !== undefined)
    .map(([key, prop]) => ({
      key,
      label: prop.label ?? key,
      kind: fieldKind(prop.schema),
      options: prop.schema.type === "picklist" ? ((prop.schema as v.PicklistSchema<readonly string[], undefined>).options as readonly string[]) : [],
      required: element.required?.includes(key) === true,
    }));
}

/** What an attribute shows in its input: highlighted lines as `1, 3`, nothing for null. */
export function fieldText(value: unknown) {
  if (value === null || value === undefined) return "";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

/** One change from the props form: the prop's key and its new value (null when emptied). */
export interface PropChange {
  key: string;
  value: string | number[] | null;
}

/** What an input's text means for the attribute: empty is null, lines are a list of numbers (NaN stays, to be refused). */
export function fieldValue(options: { field: Pick<BlockField, "kind">; text: string }): string | number[] | null {
  const { field, text } = options;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (field.kind !== "lines") return trimmed;
  return trimmed.split(/[\s,]+/).filter(Boolean).map(Number);
}

/** The catalog's own message for a value the server would refuse, or null. A missing optional value is fine. */
export function checkField(options: { node: string; key: string; value: unknown }) {
  const { node, key, value } = options;
  const element = nodeElement(node);
  const prop = element?.props?.[key];
  if (!element || !prop) return null;
  if (value === null || value === undefined || value === "") return element.required?.includes(key) ? "Required" : null;
  const result = v.safeParse(prop.schema, value);
  return result.success ? null : (result.issues[0]?.message ?? "Not valid");
}

/** Every field of a node that fails its check, by key, for finding the blocks a server problem can mean. */
export function invalidFields(options: { node: string; attrs: Record<string, unknown> }) {
  const { node, attrs } = options;
  const keys = new Set([...Object.keys(nodeElement(node)?.props ?? {}), ...(nodeElement(node)?.required ?? [])]);
  return [...keys].flatMap((key) => {
    const message = checkField({ node, key, value: attrs[key] });
    return message ? [{ key, message }] : [];
  });
}
