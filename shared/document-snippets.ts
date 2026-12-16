// Ready snippets the author's Insert menu puts into the Markdown (M15). Here, not in the app, so a server test can run
// each one through the same allowlist a save uses: the menu never offers text the server would refuse or rewrite.

export const DOCUMENT_SNIPPET_IDS = [
  "note",
  "tip",
  "warning",
  "tabs",
  "code-group",
  "steps",
  "prompt",
  "collapsible",
  "video",
  "diagram",
  "table",
] as const;
export type DocumentSnippetId = (typeof DOCUMENT_SNIPPET_IDS)[number];

/** Each snippet ends with a newline. The words in it are placeholders the author types over. */
export const DOCUMENT_SNIPPETS: Record<DocumentSnippetId, string> = {
  note: "::note\nWrite the note here.\n::\n",
  tip: "::tip\nWrite the tip here.\n::\n",
  warning: "::warning\nWrite the warning here.\n::\n",
  tabs: [
    "::tabs",
    '  :::tabs-item{label="First"}',
    "  Text of the first tab.",
    "  :::",
    "",
    '  :::tabs-item{label="Second"}',
    "  Text of the second tab.",
    "  :::",
    "::",
    "",
  ].join("\n"),
  "code-group": ["::code-group", "```bash [npm]", "npm install", "```", "", "```bash [pnpm]", "pnpm install", "```", "::", ""].join("\n"),
  steps: ["::steps{level=\"3\"}", "### First step", "", "What to do first.", "", "### Second step", "", "What to do next.", "::", ""].join("\n"),
  prompt: '::prompt{description="What this prompt does"}\nWrite the prompt here.\n::\n',
  collapsible: '::collapsible{name="More detail"}\nThe hidden text.\n::\n',
  // Stored with the id as `#id` (Comark's own way to write it); `id="..."` is read the same.
  video: '::video-embed{provider="youtube" #dQw4w9WgXcQ title="Video title"}\n::\n',
  diagram: "```mermaid\nflowchart LR\n  A[Start] --> B[Finish]\n```\n",
  table: "| Column | Column |\n| ------ | ------ |\n| Cell   | Cell   |\n",
};
