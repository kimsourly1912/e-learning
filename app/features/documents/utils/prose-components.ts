import {
  ProseA,
  ProseBlockquote,
  ProseCaution,
  ProseCode,
  ProseCodeGroup,
  ProseCollapsible,
  ProseEm,
  ProseH2,
  ProseH3,
  ProseH4,
  ProseHr,
  ProseLi,
  ProseNote,
  ProseOl,
  ProseP,
  ProseSteps,
  ProseStrong,
  ProseTabs,
  ProseTabsItem,
  ProseTbody,
  ProseTd,
  ProseTh,
  ProseThead,
  ProseTip,
  ProseTr,
  ProseUl,
  ProseWarning,
} from "@nuxt/ui/components/prose";
import LessonCheckbox from "~/features/documents/components/LessonCheckbox.vue";
import LessonCodeBlock from "~/features/documents/components/LessonCodeBlock.vue";
import LessonImage from "~/features/documents/components/LessonImage.vue";
import LessonPrompt from "~/features/documents/components/LessonPrompt.vue";
import LessonTable from "~/features/documents/components/LessonTable.vue";
import LessonVideoEmbed from "~/features/documents/components/LessonVideoEmbed.vue";

/**
 * The tags the server's allowlist can put in a render tree, and what draws each one (decision 0046). Nuxt UI's prose
 * components, except the code block, the table box, the video, the image and the task list box, which are ours. `del` and `br` stay
 * native. The renderer finds nothing else: the prose components aren't global (modules/prose-not-global.ts).
 */
export const DOCUMENT_COMPONENTS = {
  h2: ProseH2,
  h3: ProseH3,
  h4: ProseH4,
  p: ProseP,
  strong: ProseStrong,
  em: ProseEm,
  a: ProseA,
  code: ProseCode,
  ul: ProseUl,
  ol: ProseOl,
  li: ProseLi,
  blockquote: ProseBlockquote,
  hr: ProseHr,
  table: LessonTable,
  thead: ProseThead,
  tbody: ProseTbody,
  tr: ProseTr,
  th: ProseTh,
  td: ProseTd,
  img: LessonImage,
  input: LessonCheckbox,
  pre: LessonCodeBlock,
  note: ProseNote,
  tip: ProseTip,
  warning: ProseWarning,
  caution: ProseCaution,
  tabs: ProseTabs,
  "tabs-item": ProseTabsItem,
  "code-group": ProseCodeGroup,
  steps: ProseSteps,
  prompt: LessonPrompt,
  collapsible: ProseCollapsible,
  "video-embed": LessonVideoEmbed,
};
