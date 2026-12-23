import * as v from "valibot";
import {
  alignProp,
  codeLanguageProp,
  highlightsProp,
  hrefProp,
  imageAltProp,
  imageSrcProp,
  imageWidthProp,
  tableLookProps,
  textProp,
} from "./props";
import type { DocumentBlock } from "./types";

// Plain Markdown: text, headings, lists, quotes, tables, images and code.

export const MARKDOWN_BLOCKS: readonly DocumentBlock[] = [
  {
    id: "paragraph",
    label: "Text",
    kind: "block",
    elements: [{ tag: "p" }],
    insert: { group: "text", icon: "i-lucide-pilcrow", keywords: ["paragraph", "plain"], snippet: "Write here.\n" },
  },
  {
    id: "heading-2",
    label: "Heading 2",
    kind: "block",
    // `#` is read too and stored as `##` (the one automatic change).
    elements: [{ tag: "h1" }, { tag: "h2" }],
    insert: { group: "text", icon: "i-lucide-heading-2", keywords: ["title", "h2", "section"], snippet: "## Heading\n" },
  },
  {
    id: "heading-3",
    label: "Heading 3",
    kind: "block",
    elements: [{ tag: "h3" }],
    insert: { group: "text", icon: "i-lucide-heading-3", keywords: ["subtitle", "h3"], snippet: "### Heading\n" },
  },
  {
    id: "heading-4",
    label: "Heading 4",
    kind: "block",
    elements: [{ tag: "h4" }],
    insert: { group: "text", icon: "i-lucide-heading-4", keywords: ["h4"], snippet: "#### Heading\n" },
  },
  {
    id: "bullet-list",
    label: "Bullet list",
    kind: "block",
    // Comark marks a list that holds a task item with this class, and reads it back to write `- [ ]`.
    elements: [{ tag: "ul", props: { class: { schema: v.literal("contains-task-list") } } }],
    insert: { group: "list", icon: "i-lucide-list", keywords: ["unordered", "ul", "points"], snippet: "- First point\n- Second point\n" },
  },
  {
    id: "numbered-list",
    label: "Numbered list",
    kind: "block",
    elements: [{ tag: "ol", props: { start: { label: "Start at", schema: v.pipe(v.string(), v.regex(/^\d{1,9}$/)) } } }],
    insert: { group: "list", icon: "i-lucide-list-ordered", keywords: ["ordered", "ol", "1."], snippet: "1. First\n2. Second\n" },
  },
  {
    id: "list-item",
    label: "List item",
    kind: "block",
    elements: [{ tag: "li", props: { class: { schema: v.literal("task-list-item") } } }],
  },
  {
    id: "task-list",
    label: "Task list",
    kind: "block",
    // The checkbox of a task item. The server rebuilds it to the exact shape Comark writes.
    elements: [{ tag: "input", parents: ["li"] }],
    insert: { group: "list", icon: "i-lucide-list-checks", keywords: ["todo", "checkbox", "check"], snippet: "- [ ] First task\n- [ ] Second task\n" },
  },
  {
    id: "quote",
    label: "Quote",
    kind: "block",
    elements: [{ tag: "blockquote" }],
    insert: { group: "text", icon: "i-lucide-text-quote", keywords: ["blockquote", "citation"], snippet: "> A quote.\n" },
  },
  {
    id: "divider",
    label: "Divider",
    kind: "block",
    elements: [{ tag: "hr", noChildren: true }],
    insert: { group: "layout", icon: "i-lucide-minus", keywords: ["hr", "line", "separator"], snippet: "---\n" },
  },
  {
    id: "table",
    label: "Table",
    kind: "block",
    elements: [
      { tag: "table", children: ["thead", "tbody"], props: tableLookProps },
      { tag: "thead", children: ["tr"] },
      { tag: "tbody", children: ["tr"] },
      { tag: "tr", children: ["th", "td"] },
      { tag: "th", props: { style: alignProp } },
      { tag: "td", props: { style: alignProp } },
    ],
    insert: { group: "layout", icon: "i-lucide-table", keywords: ["grid", "columns", "rows"], snippet: "| Column | Column |\n| ------ | ------ |\n| Cell   | Cell   |\n" },
  },
  {
    id: "image",
    label: "Image",
    kind: "inline",
    elements: [
      {
        tag: "img",
        required: ["src", "alt"],
        noChildren: true,
        props: { src: imageSrcProp, alt: imageAltProp, title: textProp({ label: "Title", max: 300 }), width: imageWidthProp },
      },
    ],
    // No snippet: an image needs an upload first.
    insert: { group: "media", icon: "i-lucide-image", keywords: ["picture", "photo", "upload"] },
  },
  {
    id: "code-block",
    label: "Code block",
    kind: "block",
    // The block's `code` child is read with it; the `code` tag on its own is inline code.
    elements: [
      {
        tag: "pre",
        children: ["code"],
        props: { language: codeLanguageProp, filename: textProp({ label: "File name", max: 100 }), highlights: highlightsProp },
      },
    ],
    insert: { group: "code", icon: "i-lucide-code-xml", keywords: ["code", "snippet", "fence", "```"], snippet: "```ts\nconst answer = 42;\n```\n" },
  },
  {
    id: "diagram",
    label: "Diagram",
    kind: "block",
    elements: [],
    variantOf: "code-block",
    insert: {
      group: "media",
      icon: "i-lucide-git-fork",
      keywords: ["mermaid", "chart", "flowchart"],
      snippet: "```mermaid\nflowchart LR\n  A[Start] --> B[Finish]\n```\n",
    },
  },
  {
    id: "flowchart",
    label: "Flowchart",
    kind: "block",
    added: "2026-12-22",
    elements: [],
    variantOf: "code-block",
    insert: {
      group: "media",
      icon: "i-lucide-workflow",
      keywords: ["diagram", "mermaid", "process", "steps"],
      snippet: "```mermaid\nflowchart LR\n  A[Start] --> B{Is it ready?}\n  B -->|Yes| C[Publish]\n  B -->|No| D[Keep working]\n  D --> B\n```\n",
      starter: true,
    },
  },
  {
    id: "sequence-diagram",
    label: "Sequence diagram",
    kind: "block",
    added: "2026-12-22",
    elements: [],
    variantOf: "code-block",
    insert: {
      group: "media",
      icon: "i-lucide-arrow-right-left",
      keywords: ["sequence", "diagram", "mermaid", "messages", "api"],
      snippet: "```mermaid\nsequenceDiagram\n  participant B as Browser\n  participant S as Server\n  B->>S: Ask for the page\n  S-->>B: Send the page\n```\n",
      starter: true,
    },
  },
  {
    id: "erd",
    label: "ERD",
    kind: "block",
    added: "2026-12-22",
    elements: [],
    variantOf: "code-block",
    insert: {
      group: "media",
      icon: "i-lucide-database",
      keywords: ["entity relationship", "diagram", "mermaid", "database", "tables"],
      snippet: "```mermaid\nerDiagram\n  COURSE ||--o{ LESSON : has\n  COURSE {\n    int id PK\n    string title\n  }\n  LESSON {\n    int id PK\n    int course_id FK\n    string title\n  }\n```\n",
      starter: true,
    },
  },
  { id: "bold", label: "Bold", kind: "inline", elements: [{ tag: "strong" }] },
  { id: "italic", label: "Italic", kind: "inline", elements: [{ tag: "em" }] },
  { id: "strike", label: "Strikethrough", kind: "inline", elements: [{ tag: "del" }] },
  { id: "inline-code", label: "Inline code", kind: "inline", elements: [{ tag: "code", children: [] }] },
  { id: "link", label: "Link", kind: "inline", elements: [{ tag: "a", required: ["href"], props: { href: hrefProp } }] },
  { id: "line-break", label: "Line break", kind: "inline", elements: [{ tag: "br", noChildren: true }] },
];
