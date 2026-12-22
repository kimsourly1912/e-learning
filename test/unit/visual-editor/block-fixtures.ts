// Markdown for each catalog block (M17), in the common forms authors write. The round-trip test runs each through the
// server's allowlist (which gives the canonical form) and then through the visual editor's converters and schema.
// Every catalog block needs at least one entry (a test checks), so a new block comes with its fixture.

const IMAGE = "/files/lesson-images/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.webp";

export const BLOCK_FIXTURES: Record<string, readonly string[]> = {
  paragraph: ["Plain text.\n", "Two\nlines in one paragraph.\n\nA second paragraph.\n", "Escaped \\*stars\\* and \\[brackets\\].\n"],
  "heading-2": ["## Heading two\n", "# Heading one becomes two\n", "## Heading with **bold** and `code`\n"],
  "heading-3": ["### Heading three\n"],
  "heading-4": ["#### Heading four\n"],
  "bullet-list": [
    "- one\n- two\n",
    "- one\n- two\n  - nested\n  - nested two\n- three\n",
    "- one\n\n  a second paragraph\n- two\n",
    "- one\n\n  - nested after a paragraph\n- two\n",
    "- item\n\n  ```ts\n  const x = 1;\n  ```\n",
  ],
  "numbered-list": ["1. one\n2. two\n", "3. three\n4. four\n", "0. zero\n", "1. one\n2. two\n\n   more of two\n"],
  "list-item": ["- a list item with **bold**\n"],
  "task-list": [
    "- [ ] open\n- [x] done\n",
    "- plain\n- [ ] task\n",
    "- [ ] task\n  - nested under a task\n- [x] done\n",
    "- [x] **bold** task\n",
  ],
  quote: ["> A quote.\n", "> One.\n>\n> Two.\n", "> Text\n>\n> - a list in a quote\n"],
  divider: ["Above.\n\n---\n\nBelow.\n"],
  table: [
    "| Column | Column |\n| ------ | ------ |\n| Cell   | Cell   |\n",
    "| Left | Center | Right |\n| :--- | :----: | ----: |\n| a    | **b**  | `c`   |\n",
    "| Only | Header |\n| ---- | ------ |\n",
    "| a | b |\n| - | - |\n|   | x |\n",
  ],
  image: [`![An uploaded diagram](${IMAGE})\n`, `![With a title](${IMAGE} "A title")\n`, `![Smaller](${IMAGE} "A title"){width="60"}\n`, `Text \\{width="60"} ![icon](${IMAGE})\\{width="60"}\n`, `Text before ![inline](${IMAGE}) and after.\n`],
  "code-block": [
    "```ts\nconst a = 1;\n```\n",
    "```ts [app.ts] {1,3}\nconst a = 1;\nconst b = 2;\nconsole.log(a + b);\n```\n",
    "```\nno language\n```\n",
    "```text\nplain\n```\n",
    "```bash {2}\nnpm i\nnpm run dev\n```\n",
    "```ts\n  indented\n\ttab\n\n```\n",
    "```\n\n```\n",
  ],
  diagram: ["```mermaid\nflowchart LR\n  A[Start] --> B[Finish]\n```\n"],
  flowchart: ["```mermaid\nflowchart LR\n  A[Start] --> B{Is it ready?}\n  B -->|Yes| C[Publish]\n```\n"],
  "sequence-diagram": ["```mermaid\nsequenceDiagram\n  B->>S: Ask\n  S-->>B: Answer\n```\n"],
  erd: ["```mermaid\nerDiagram\n  COURSE ||--o{ LESSON : has\n  COURSE {\n    int id PK\n  }\n```\n"],
  bold: ["Some **bold** text.\n", "**bold *and italic* inside**\n"],
  italic: ["Some *italic* text.\n", "*italic **and bold** inside*\n"],
  strike: ["Some ~~struck~~ text.\n", "**~~struck bold~~**\n"],
  "inline-code": ["Some `code` here.\n", "**bold `code` bold**\n"],
  link: [
    "A [link](https://example.com/page?x=1).\n",
    "A [mail link](mailto:someone@example.com), a [course link](/courses/web-basics) and an [anchor](#select-basics).\n",
    "A [link with **bold**](https://example.com).\n",
    "A [`code` link](https://example.com).\n",
  ],
  "line-break": ["A line  \nbreak.\n", "Backslash\\\nbreak.\n"],
  note: ["::note\nA note.\n::\n", "::note\nPara one.\n\nPara two.\n::\n", "::note\n- a list\n- in a note\n::\n", "::note\n::\n"],
  tip: ["::tip\nA tip with **bold**.\n::\n", "::tip\nText\n\n::warning\nNested.\n::\n::\n"],
  warning: ["::warning\nA warning.\n::\n"],
  caution: ["::caution\nA caution.\n::\n"],
  tabs: [
    '::tabs\n:::tabs-item{label="npm"}\nnpm install\n:::\n\n:::tabs-item{label="pnpm"}\npnpm install\n:::\n::\n',
    '::tabs\n:::tabs-item{label="Code"}\n```ts\nconst a = 1;\n```\n:::\n::\n',
  ],
  "code-group": ["::code-group\n```bash [npm]\nnpm run dev\n```\n\n```bash [pnpm]\npnpm dev\n```\n::\n"],
  steps: ['::steps{level="3"}\n### Install\n\nRun the installer.\n\n### Run\n\nStart it.\n::\n', "::steps\n### Only a heading\n::\n"],
  prompt: ['::prompt{description="Ask the AI for a spec"}\nWrite a one-page spec for a to-do app.\n::\n', "::prompt\n::\n"],
  collapsible: ['::collapsible{name="More detail"}\nHidden text.\n::\n', "::collapsible\nNo name.\n::\n"],
  video: [
    '::video-embed{provider="youtube" id="a1B2c3D4e5F" title="Writing a spec"}\n::\n',
    '::video-embed{provider="vimeo" id="123456789"}\n::\n',
  ],
};
