import * as v from "valibot";
import { STEP_LEVELS, VIDEO_PROVIDERS, textProp, videoIdProp } from "./props";
import type { DocumentBlock } from "./types";

// Comark components: `::name{props}` blocks. Each is drawn by its own component on the lesson page.

interface CalloutOptions {
  id: string;
  label: string;
  icon: string;
}

function callout(options: CalloutOptions): DocumentBlock {
  const { id, label, icon } = options;
  return {
    id,
    label,
    kind: "component",
    elements: [{ tag: id, node: id }],
    insert: { group: "callout", icon, keywords: ["callout", "alert", "box"], snippet: `::${id}\nWrite the ${id} here.\n::\n` },
  };
}

export const COMPONENT_BLOCKS: readonly DocumentBlock[] = [
  callout({ id: "note", label: "Note", icon: "i-lucide-info" }),
  callout({ id: "tip", label: "Tip", icon: "i-lucide-lightbulb" }),
  callout({ id: "warning", label: "Warning", icon: "i-lucide-triangle-alert" }),
  callout({ id: "caution", label: "Caution", icon: "i-lucide-octagon-alert" }),
  {
    id: "tabs",
    label: "Tabs",
    kind: "component",
    elements: [
      { tag: "tabs", node: "tabs", children: ["tabs-item"], noText: true },
      { tag: "tabs-item", node: "tabsItem", parents: ["tabs"], required: ["label"], props: { label: textProp({
        label: "Tab label",
        max: 40,
      }) } },
    ],
    insert: {
      group: "layout",
      icon: "i-lucide-panels-top-left",
      keywords: ["tab", "switch", "options"],
      snippet: [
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
    },
  },
  {
    id: "code-group",
    label: "Code group",
    kind: "component",
    elements: [{ tag: "code-group", node: "codeGroup", children: ["pre"], noText: true }],
    insert: {
      group: "code",
      icon: "i-lucide-square-code",
      keywords: ["code", "tabs", "install"],
      snippet: ["::code-group", "```bash [npm]", "npm install", "```", "", "```bash [pnpm]", "pnpm install", "```", "::", ""].join("\n"),
    },
  },
  {
    id: "steps",
    label: "Steps",
    kind: "component",
    elements: [
      {
        tag: "steps",
        node: "steps",
        props: { level: { label: "Step heading level", schema: v.picklist(STEP_LEVELS) } },
      },
    ],
    insert: {
      group: "layout",
      icon: "i-lucide-list-ordered",
      keywords: ["guide", "how to", "walkthrough"],
      snippet: ['::steps{level="3"}', "### First step", "", "What to do first.", "", "### Second step", "", "What to do next.", "::", ""].join("\n"),
    },
  },
  {
    id: "prompt",
    label: "Prompt",
    kind: "component",
    elements: [{ tag: "prompt", node: "prompt", props: { description: textProp({ label: "Description", max: 120 }) } }],
    insert: {
      group: "code",
      icon: "i-lucide-terminal",
      keywords: ["ai", "copy"],
      snippet: '::prompt{description="What this prompt does"}\nWrite the prompt here.\n::\n',
    },
  },
  {
    id: "collapsible",
    label: "Collapsible",
    kind: "component",
    elements: [{ tag: "collapsible", node: "collapsible", props: { name: textProp({ label: "Name", max: 40 }) } }],
    insert: {
      group: "layout",
      icon: "i-lucide-chevrons-up-down",
      keywords: ["details", "toggle", "hidden", "more"],
      snippet: '::collapsible{name="More detail"}\nThe hidden text.\n::\n',
    },
  },
  {
    id: "video",
    label: "Video",
    kind: "component",
    elements: [
      {
        tag: "video-embed",
        node: "videoEmbed",
        noChildren: true,
        required: ["provider", "id"],
        // In this order: Comark writes props in the order they are given, so the editor writes them the same way.
        props: {
          provider: { label: "Provider", schema: v.picklist(VIDEO_PROVIDERS) },
          id: videoIdProp,
          title: textProp({ label: "Title", max: 120 }),
        },
      },
    ],
    insert: {
      group: "media",
      icon: "i-lucide-circle-play",
      keywords: ["youtube", "vimeo", "embed"],
      // Stored with the id as `#id` (Comark's own way to write it); `id="..."` is read the same.
      snippet: '::video-embed{provider="youtube" #dQw4w9WgXcQ title="Video title"}\n::\n',
    },
  },
];
