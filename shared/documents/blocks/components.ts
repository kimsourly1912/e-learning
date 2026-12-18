import * as v from "valibot";
import { STEP_LEVELS, VIDEO_PROVIDERS, textProp, videoIdProp } from "./props";
import type { DocumentBlock } from "./types";

// Comark components: `::name{props}` blocks. Each is drawn by its own component on the lesson page.

function callout(id: string, label: string, icon: string, textMenu: boolean): DocumentBlock {
  return {
    id,
    label,
    kind: "component",
    elements: [{ tag: id, node: id }],
    insert: { icon, keywords: ["callout", "alert", "box"], snippet: `::${id}\nWrite the ${id} here.\n::\n`, textMenu },
  };
}

export const COMPONENT_BLOCKS: readonly DocumentBlock[] = [
  callout("note", "Note", "i-lucide-info", true),
  callout("tip", "Tip", "i-lucide-lightbulb", true),
  callout("warning", "Warning", "i-lucide-triangle-alert", true),
  callout("caution", "Caution", "i-lucide-octagon-alert", false),
  {
    id: "tabs",
    label: "Tabs",
    kind: "component",
    elements: [
      { tag: "tabs", node: "tabs", children: ["tabs-item"], noText: true },
      { tag: "tabs-item", node: "tabsItem", parents: ["tabs"], required: ["label"], props: { label: textProp("Tab label", 40) } },
    ],
    insert: {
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
      textMenu: true,
    },
  },
  {
    id: "code-group",
    label: "Code group",
    kind: "component",
    elements: [{ tag: "code-group", node: "codeGroup", children: ["pre"], noText: true }],
    insert: {
      icon: "i-lucide-square-code",
      keywords: ["code", "tabs", "install"],
      snippet: ["::code-group", "```bash [npm]", "npm install", "```", "", "```bash [pnpm]", "pnpm install", "```", "::", ""].join("\n"),
      textMenu: true,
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
      icon: "i-lucide-list-ordered",
      keywords: ["guide", "how to", "walkthrough"],
      snippet: ['::steps{level="3"}', "### First step", "", "What to do first.", "", "### Second step", "", "What to do next.", "::", ""].join("\n"),
      textMenu: true,
    },
  },
  {
    id: "prompt",
    label: "Prompt",
    kind: "component",
    elements: [{ tag: "prompt", node: "prompt", props: { description: textProp("Description", 120) } }],
    insert: {
      icon: "i-lucide-terminal",
      keywords: ["ai", "copy"],
      snippet: '::prompt{description="What this prompt does"}\nWrite the prompt here.\n::\n',
      textMenu: true,
    },
  },
  {
    id: "collapsible",
    label: "Collapsible",
    kind: "component",
    elements: [{ tag: "collapsible", node: "collapsible", props: { name: textProp("Name", 40) } }],
    insert: {
      icon: "i-lucide-chevrons-up-down",
      keywords: ["details", "toggle", "hidden", "more"],
      snippet: '::collapsible{name="More detail"}\nThe hidden text.\n::\n',
      textMenu: true,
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
          title: textProp("Title", 120),
        },
      },
    ],
    insert: {
      icon: "i-lucide-circle-play",
      keywords: ["youtube", "vimeo", "embed"],
      // Stored with the id as `#id` (Comark's own way to write it); `id="..."` is read the same.
      snippet: '::video-embed{provider="youtube" #dQw4w9WgXcQ title="Video title"}\n::\n',
      textMenu: true,
    },
  },
];
