<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import type { DropdownMenuItem } from "@nuxt/ui";
import { CODE_LANGUAGES } from "#shared/documents";
import LessonMermaid from "~/features/documents/components/LessonMermaid.vue";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import { checkDiagram } from "~/features/documents/editor/check-diagram";
import { cursorAfter } from "~/features/documents/editor/cursor-after";
import { useCopy } from "~/features/documents/composables/use-copy";
import BlockBar from "./BlockBar.vue";
import BlockFrame from "./BlockFrame.vue";
import { useCursorInside } from "./use-cursor-inside";

// A code block, and a Mermaid diagram, which is the same block in the `mermaid` language (M17), drawn as learners see
// them (M24, decision 0064). Code: the file name, the highlighted lines, the language (a menu) and Copy. A diagram: the
// drawing, and "Edit diagram" for its Mermaid text, with what is wrong in it. The file name and the highlighted lines
// are set in the bar's settings. The one `pre` stays in the page whatever the language: it holds the block's text.

const props = defineProps(nodeViewProps);

const isDiagram = computed(() => props.node.attrs.language === "mermaid");
const problems = computed(() => problemsOf(props.decorations));
const inside = useCursorInside(props);
/** In a code group the file name is on the block's tab, so it isn't shown again. */
const grouped = computed(() => {
  const pos = props.getPos();
  return pos !== undefined && props.editor.state.doc.resolve(pos).parent.type.name === "codeGroup";
});
const { copied, copy } = useCopy();

function setLanguage(language: string | null) {
  props.updateAttributes({ language });
}

const languages = computed<DropdownMenuItem[]>(() =>
  [null, ...CODE_LANGUAGES].map((language) => ({
    label: language ?? "Not set",
    type: "checkbox",
    checked: props.node.attrs.language === language,
    onUpdateChecked: () => setLanguage(language),
  })),
);

function update(change: PropChange) {
  props.updateAttributes({ [change.key]: change.value });
}

// ---- Highlighted lines: bands behind the text, at the lines' own height (`leading-6`, under the `p-4`). Lines don't
// wrap, as on the lesson page, so line n is always the nth band down.
const bands = computed<number[]>(() => {
  const lines = props.node.textContent.split("\n").length;
  const highlights = (props.node.attrs.highlights ?? []) as number[];
  return isDiagram.value ? [] : highlights.filter((line) => Number.isInteger(line) && line >= 1 && line <= lines);
});
/** NodeViewContent wraps lines with a style of its own, which only a style can replace. */
const NO_WRAP = { whiteSpace: "pre" } as const;

// ---- The diagram: drawn and checked a moment after its text stops changing.
const DRAW_DELAY_MS = 500;
const source = ref(props.node.textContent);
const wrong = ref("");
/** The last text that could be drawn: what stays on screen beside the text while a line is half written. */
const good = ref(props.node.textContent);
let timer: ReturnType<typeof setTimeout> | undefined;

watch(
  () => props.node.textContent,
  (text) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      source.value = text;
    }, DRAW_DELAY_MS);
  },
);
onBeforeUnmount(() => clearTimeout(timer));

watch(
  [source, isDiagram],
  async () => {
    const text = source.value;
    // An empty diagram is one being written, not a mistake.
    if (!isDiagram.value || text.trim() === "") {
      wrong.value = "";
      good.value = text;
      return;
    }
    const result = await checkDiagram(text);
    // The author typed on meanwhile: this answer is about older text.
    if (text !== props.node.textContent) return;
    wrong.value = result.ok ? "" : result.message;
    if (result.ok) good.value = text;
  },
  { immediate: true },
);

// An empty diagram has nothing to draw, so its text is open. The cursor coming in opens it too: nobody types into
// text they can't see.
const editing = ref(isDiagram.value && props.node.textContent === "");
watch([inside, isDiagram], () => {
  if (isDiagram.value && (inside.value || props.node.textContent === "")) editing.value = true;
});

/** Puts the cursor past this block, so it is never left in text that is closed. */
function leave(options: { focus: boolean }) {
  const pos = props.getPos();
  if (pos === undefined) return;
  const end = pos + props.node.nodeSize;
  const chain = options.focus ? props.editor.chain().focus() : props.editor.chain();
  chain
    .command(({ tr }) => {
      cursorAfter({ tr, end });
      // Not an edit of the author's: nothing to undo.
      tr.setMeta("addToHistory", false);
      return true;
    })
    .run();
}

function done() {
  editing.value = false;
  leave({ focus: true });
}

// The editor opens with the cursor at the start of the lesson, which may be a diagram: that is not the author going
// into it.
onMounted(() =>
  nextTick(() => {
    const pos = props.getPos();
    if (pos === undefined || !isDiagram.value || editing.value) return;
    const { from, to } = props.editor.state.selection;
    if (from > pos && to < pos + props.node.nodeSize) leave({ focus: false });
  }),
);
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      :class="grouped ? '' : 'my-5'"
      :problems="problems"
      :selected="selected"
    >
      <div
        class="group/block @container relative"
        :class="isDiagram ? '' : 'border border-default bg-default'"
        :data-testid="isDiagram ? 'diagram-block' : 'code-block'"
      >
        <BlockBar
          node="codeBlock"
          :attrs="node.attrs"
          :only="isDiagram ? ['language'] : undefined"
          :shown="selected || inside"
          @update="update"
        >
          <template
            v-if="isDiagram && !editing"
            #actions
          >
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-pencil"
              label="Edit diagram"
              data-testid="diagram-edit"
              @click="editing = true"
            />
          </template>
          <UButton
            v-if="isDiagram && editing"
            color="neutral"
            variant="outline"
            size="xs"
            label="Done"
            data-testid="diagram-done"
            @click="done"
          />
          <template v-if="!isDiagram">
            <UDropdownMenu
              :items="languages"
              :modal="false"
              :content="{ align: 'end' }"
              :ui="{ content: 'max-h-64 overflow-y-auto' }"
            >
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                :label="node.attrs.language ?? 'plain'"
                aria-label="Code language"
                data-testid="code-language"
              />
            </UDropdownMenu>
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
              :aria-label="copied ? 'Copied' : 'Copy code'"
              data-testid="code-copy"
              @click="copy(node.textContent)"
            />
          </template>
        </BlockBar>

        <div
          v-if="!isDiagram && !grouped && node.attrs.filename"
          class="border-b border-default px-4 py-2 text-xs text-muted"
          contenteditable="false"
          data-testid="code-filename"
        >
          {{ node.attrs.filename }}
        </div>

        <div :class="isDiagram && editing ? 'grid gap-3 pt-10 @2xl:grid-cols-2' : ''">
          <!-- After the drawing: beside it in a wide editor, under it in a narrow one. -->
          <div
            v-show="!isDiagram || editing"
            class="min-w-0"
            :class="isDiagram ? 'order-last' : ''"
          >
            <div
              class="relative"
              :class="isDiagram ? 'border border-default bg-muted' : ''"
            >
              <div
                v-for="line in bands"
                :key="line"
                class="absolute inset-x-0 h-6 bg-elevated"
                :style="{ top: `calc(var(--spacing) * ${4 + (line - 1) * 6})` }"
                contenteditable="false"
                aria-hidden="true"
                data-testid="code-highlight"
              />
              <pre
                class="shiki-code relative overflow-x-auto p-4 text-sm leading-6"
                :data-language="node.attrs.language ?? undefined"
                spellcheck="false"
              ><NodeViewContent
                as="code"
                :style="NO_WRAP"
              /></pre>
            </div>
            <div
              v-if="isDiagram"
              aria-live="polite"
              contenteditable="false"
            >
              <p
                v-if="wrong"
                class="mt-1 text-xs text-error"
                data-testid="diagram-error"
              >
                {{ wrong }}
              </p>
            </div>
          </div>
          <div
            v-if="isDiagram && source.trim() !== ''"
            class="min-w-0"
            :class="editing ? '*:my-0' : ''"
            contenteditable="false"
            data-testid="mermaid-preview"
          >
            <!-- With the text closed, exactly what the learner gets, a diagram that can't be drawn included. -->
            <LessonMermaid :source="editing && good.trim() !== '' ? good : source" />
          </div>
          <p
            v-else-if="isDiagram"
            class="p-4 text-sm text-muted"
            contenteditable="false"
          >
            The drawing shows here.
          </p>
        </div>
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>
