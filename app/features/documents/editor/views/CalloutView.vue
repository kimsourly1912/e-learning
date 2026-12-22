<script setup lang="ts">
import { ProseCaution, ProseNote, ProseTip, ProseWarning } from "@nuxt/ui/components/prose";
import type { DropdownMenuItem } from "@nuxt/ui";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "~/features/documents/editor/block-problems";
import { TURN_INTO_TARGETS } from "~/features/documents/editor/turn-into";
import BlockBar from "./BlockBar.vue";
import BlockFrame from "./BlockFrame.vue";
import { useCursorInside } from "./use-cursor-inside";

// note, tip, warning and caution (M25): the lesson page's own callout, with the text editable inside. The bar's menu
// changes one into another, with the same command as "Turn into".

const props = defineProps(nodeViewProps);

const CALLOUTS = { note: ProseNote, tip: ProseTip, warning: ProseWarning, caution: ProseCaution };
const KINDS = TURN_INTO_TARGETS.filter((target) => target.group === "callout");

const kind = computed(() => props.node.type.name as keyof typeof CALLOUTS);
const current = computed(() => KINDS.find((target) => target.id === kind.value));
const problems = computed(() => problemsOf(props.decorations));
const inside = useCursorInside(props);

function turn(target: string) {
  const pos = props.getPos();
  if (pos !== undefined) props.editor.chain().focus().turnInto({ target, pos }).run();
}

const menu = computed<DropdownMenuItem[]>(() =>
  KINDS.map((target) => ({
    label: target.label,
    icon: target.icon,
    type: "checkbox",
    checked: target.id === kind.value,
    onUpdateChecked: () => turn(target.id),
  })),
);
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      class="my-5"
      :problems="problems"
      :selected="selected"
    >
      <div
        class="group/block relative"
        data-testid="callout-block"
        :data-callout="kind"
      >
        <component
          :is="CALLOUTS[kind]"
          class="my-0"
        >
          <!-- The first line starts beside the icon, as on the lesson page. -->
          <NodeViewContent class="inline [&>*+*]:mt-5 [&>p:first-child]:inline [&>p:only-child]:leading-6" />
        </component>
        <BlockBar
          :node="kind"
          :attrs="node.attrs"
          :shown="selected || inside"
          above
        >
          <template #actions>
            <UDropdownMenu
              :items="menu"
              :modal="false"
              :content="{ align: 'end' }"
            >
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                :icon="current?.icon"
                trailing-icon="i-lucide-chevron-down"
                :label="current?.label"
                aria-label="Callout kind"
                data-testid="callout-kind"
              />
            </UDropdownMenu>
          </template>
        </BlockBar>
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>
