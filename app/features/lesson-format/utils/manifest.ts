import manifestJson from "~~/public/lesson-format/v1.json";
import exampleFile from "~~/public/lesson-format/example.md?raw";

// The public format page reads the same manifest the site serves at /lesson-format/v1.json (written by
// `pnpm format:build`, kept in step by a test), so the page and the file an agent downloads can't disagree. It is
// imported at build time: the page is server-rendered and needs no request for it.

export interface ManifestProp {
  type?: string;
  label?: string;
  /** Rules in words ("Keep it on one line"). */
  rules?: readonly string[];
  maxLength?: number;
  /** The only values the prop may have. */
  values?: readonly string[];
  pattern?: string;
}

export interface ManifestElement {
  tag: string;
  props?: Record<string, ManifestProp>;
  required?: readonly string[];
  parents?: readonly string[];
  children?: readonly string[];
}

export interface ManifestBlock {
  id: string;
  label: string;
  kind: string;
  /** What the editor inserts. A few blocks (inline marks, list item, image) have none. */
  snippet?: string;
  elements: readonly ManifestElement[];
}

export interface ManifestField {
  name: string;
  required: boolean;
  type?: string;
  const?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  /** The field is still read but ignored (slug since M20): the page says so instead of "optional". */
  deprecated?: boolean;
  note?: string;
}

export interface ManifestProblem {
  code: string;
  fix: string;
}

export interface LessonFormatManifest {
  format: string;
  about: string;
  versioning: string;
  check: { method: string; url: string; request: string; response: string; limits: { requestBytes: number; callsPerMinutePerIp: number; maxProblems: number }; account: string };
  frontMatter: { rules: string; fields: readonly ManifestField[] };
  body: { headings: string; links: string; images: string; html: string; codeLanguages: readonly string[] };
  blocks: readonly ManifestBlock[];
  problems: readonly ManifestProblem[];
}

// `as`: TypeScript gives an element the props of its neighbours in the file as `undefined`, which no prop here can be.
export const manifest = manifestJson as LessonFormatManifest;

/** `example.md`: every block, and a file that passes the check. */
export const example: string = exampleFile;

/** The files an agent can download, in the order the page lists them. */
export const FORMAT_FILES = [
  { path: "/lesson-format/v1.json", label: "v1.json", note: "The manifest: every block, its props and rules, the front matter fields and the problem codes." },
  { path: "/lesson-format/front-matter.schema.json", label: "front-matter.schema.json", note: "JSON Schema for the front matter." },
  { path: "/lesson-format/example.md", label: "example.md", note: "A complete lesson file that uses every block and passes the check." },
  { path: "/lesson-format/SKILL.md", label: "SKILL.md", note: "Instructions an AI agent can load to write lesson files." },
  { path: "/llms.txt", label: "llms.txt", note: "A short index of all of the above for AI agents." },
] as const;

/** One line for a field's rule: `string, 1 to 120 characters`. */
export function fieldRule(field: ManifestField) {
  if (field.const !== undefined) return `exactly ${field.const}`;
  const parts: string[] = [];
  if (field.type) parts.push(field.type);
  if (field.minLength !== undefined && field.maxLength !== undefined) parts.push(`${field.minLength} to ${field.maxLength} characters`);
  else if (field.maxLength !== undefined) parts.push(`up to ${field.maxLength} characters`);
  if (field.minimum !== undefined && field.maximum !== undefined) parts.push(`${field.minimum} to ${field.maximum}`);
  else if (field.minimum !== undefined) parts.push(`${field.minimum} or more`);
  return parts.join(", ");
}

/** One line for a prop's rule: `Tab label: required, text, up to 40 characters. Write something here.` */
export function propRule(options: { name: string; prop: ManifestProp; required: boolean }) {
  const { name, prop, required } = options;
  const parts = [required ? "required" : "optional"];
  if (prop.values) parts.push(`one of ${prop.values.join(", ")}`);
  if (prop.maxLength !== undefined) parts.push(`up to ${prop.maxLength} characters`);
  if (prop.rules?.length) parts.push(prop.rules.join("; "));
  return { name: prop.label ?? name, text: parts.join(", ") };
}
