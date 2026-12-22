<script setup lang="ts">
import { useAuthorDraft, useConfirmDiscard } from "~/utils/author-leave";
import { useMediaQuery } from "@vueuse/core";
import { VueDraggable } from "vue-draggable-plus";
import type { CourseView } from "#shared/contracts/course";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { LESSON_TYPE_ICONS } from "~/features/authoring/utils/lesson-types";
import { arrangeSections, boardFrom, boardOrder, stepLesson, stepSection } from "~/features/authoring/utils/outline-board";
import type { BoardSection } from "~/features/authoring/utils/outline-board";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";

// The reorder board: the whole outline as short rows, for moving many things at once. Drag a row by its handle (a
// lesson may go to another section), or focus a handle and use the arrow keys. Nothing is saved until "Save order",
// which sends the whole order in one request guarded by the course version (section.arrange). If the outline changed
// meanwhile, the board shows the latest order and the author moves again.

const props = defineProps<{ course: CourseView }>();
const emit = defineEmits<{ update: [course: CourseView, ownVersionBump: boolean] }>();
const open = defineModel<boolean>("open", { required: true });
const { report } = useAuthorErrors();
const toast = useToast();
/** Under 640px the board fills the screen, like the exam question editor. */
const fullscreen = useMediaQuery("(width < 40rem)");

const board = ref<BoardSection[]>([]);
const savedOrder = ref("");
const collapsed = ref(false);
const saving = ref(false);
const conflict = ref(false);
const announcement = ref("");
const boardRoot = useTemplateRef("boardRoot");

const changed = computed(() => boardOrder(board.value) !== savedOrder.value);
const askDiscard = useConfirmDiscard();
useAuthorDraft(() => open.value && changed.value);
const lessonCount = computed(() => board.value.reduce((sum, section) => sum + section.lessons.length, 0));

function reset(course: CourseView) {
  board.value = boardFrom(course);
  savedOrder.value = boardOrder(board.value);
}

watch(open, (isOpen) => {
  if (!isOpen) return;
  reset(props.course);
  conflict.value = false;
  announcement.value = "";
});

async function requestClose(next = false) {
  if (!next && !saving.value && (!changed.value || await askDiscard())) open.value = false;
}

async function focusHandle(id: string) {
  await nextTick();
  boardRoot.value?.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus();
}

interface OnSectionKeyOptions {
  event: KeyboardEvent;
  index: number;
}

function onSectionKey(options: OnSectionKeyOptions) {
  const { event, index } = options;
  const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (!offset) return;
  event.preventDefault();
  const section = board.value[index];
  const to = stepSection({ board: board.value, index, offset });
  if (!section || to === null) return;
  announcement.value = `Section “${section.title}” moved to position ${to + 1} of ${board.value.length}.`;
  void focusHandle(section.id);
}

interface OnLessonKeyOptions {
  event: KeyboardEvent;
  sectionIndex: number;
  lessonIndex: number;
}

function onLessonKey(options: OnLessonKeyOptions) {
  const { event, sectionIndex, lessonIndex } = options;
  const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (!offset) return;
  event.preventDefault();
  const lesson = board.value[sectionIndex]?.lessons[lessonIndex];
  const to = stepLesson({ board: board.value, sectionIndex, lessonIndex, offset });
  if (!lesson || !to) return;
  const section = board.value[to.sectionIndex]!;
  announcement.value = `“${lesson.title}” moved to position ${to.lessonIndex + 1} of ${section.lessons.length} in “${section.title}”.`;
  void focusHandle(lesson.id);
}

async function save() {
  saving.value = true;
  try {
    const view = await useRpc().section.arrange({ courseId: props.course.id, expectedVersion: props.course.version, sections: arrangeSections(board.value) });
    emit("update", view, true);
    toast.add({ title: "Order saved" });
    open.value = false;
  } catch (error) {
    if (rpcErrorCode(error) !== "VERSION_CONFLICT") {
      await report(error);
      return;
    }
    // Another tab or window changed the outline: show the latest order on the page and on the board.
    try {
      const latest = await useRpc().course.get({ id: props.course.id });
      emit("update", latest, false);
      reset(latest);
      conflict.value = true;
    } catch (reloadError) {
      await report(reloadError);
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal
    :open="open"
    title="Reorder the outline"
    description="Drag sections and lessons by their handle, or focus a handle and press the up and down arrow keys. Nothing is saved until you save."
    :dismissible="!saving"
    :fullscreen="fullscreen"
    :ui="{ content: 'sm:max-w-2xl' }"
    @update:open="requestClose"
  >
    <template #body>
      <div
        ref="boardRoot"
        data-testid="reorder-board"
      >
        <UAlert
          v-if="conflict"
          class="mb-4"
          color="warning"
          variant="subtle"
          title="The outline changed in another tab or window"
          description="The board now shows the latest order. Make your moves again, then save."
        />
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <USwitch
            v-model="collapsed"
            label="Collapse sections"
          />
          <p class="text-xs text-muted tabular-nums">
            {{ board.length }} {{ board.length === 1 ? "section" : "sections" }} · {{ lessonCount }}
            {{ lessonCount === 1 ? "lesson" : "lessons" }}
          </p>
        </div>

        <VueDraggable
          v-model="board"
          tag="ol"
          class="space-y-2"
          :group="{ name: 'board-sections', pull: false, put: false }"
          handle="[data-section-handle]"
          :animation="150"
          ghost-class="opacity-40"
        >
          <li
            v-for="(section, sectionIndex) in board"
            :key="section.id"
            class="border border-default bg-default"
            :data-testid="`board-section-${sectionIndex}`"
          >
            <div class="flex items-center gap-2 bg-elevated/50 py-1 pl-1 pr-3">
              <UButton
                data-section-handle
                :data-handle="section.id"
                icon="i-lucide-grip-vertical"
                color="neutral"
                variant="ghost"
                size="sm"
                class="cursor-grab touch-none active:cursor-grabbing"
                :aria-label="`Move section ${section.title}`"
                aria-describedby="reorder-board-help"
                @keydown="onSectionKey({ event: $event, index: sectionIndex })"
              />
              <span class="min-w-0 flex-1 truncate font-medium">{{ sectionIndex + 1 }}. {{ section.title }}</span>
              <span class="shrink-0 text-xs text-muted tabular-nums">
                {{ section.lessons.length }} {{ section.lessons.length === 1 ? "lesson" : "lessons" }}
              </span>
            </div>
            <div
              v-show="!collapsed"
              class="relative border-t border-default"
            >
              <!-- An empty section still takes a dropped lesson: the list keeps its height, the hint sits over it. -->
              <p
                v-if="section.lessons.length === 0"
                class="pointer-events-none absolute inset-0 flex items-center px-3 text-xs text-muted"
              >
                No lessons. Drop one here.
              </p>
              <VueDraggable
                v-model="section.lessons"
                tag="ul"
                class="min-h-9 divide-y divide-default"
                group="board-lessons"
                handle="[data-lesson-handle]"
                :animation="150"
                ghost-class="opacity-40"
              >
                <li
                  v-for="(lesson, lessonIndex) in section.lessons"
                  :key="lesson.id"
                  class="flex items-center gap-2 bg-default py-0.5 pl-1 pr-3"
                  :data-testid="`board-lesson-${lesson.id}`"
                >
                  <UButton
                    data-lesson-handle
                    :data-handle="lesson.id"
                    icon="i-lucide-grip-vertical"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="cursor-grab touch-none active:cursor-grabbing"
                    :aria-label="`Move lesson ${lesson.title}`"
                    aria-describedby="reorder-board-help"
                    @keydown="onLessonKey({ event: $event, sectionIndex, lessonIndex })"
                  />
                  <UIcon
                    :name="LESSON_TYPE_ICONS[lesson.type]"
                    class="size-4 shrink-0 text-muted"
                  />
                  <span class="min-w-0 flex-1 truncate">{{ lesson.title }}</span>
                </li>
              </VueDraggable>
            </div>
          </li>
        </VueDraggable>

        <p
          id="reorder-board-help"
          class="sr-only"
        >
          Press the up or down arrow key to move it one place. A lesson moves into the next section past the edge of its own.
        </p>
        <p
          class="sr-only"
          aria-live="polite"
        >
          {{ announcement }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-end gap-2">
        <p
          v-if="changed"
          class="mr-auto text-sm text-warning"
        >
          Unsaved order
        </p>
        <UButton
          color="neutral"
          variant="outline"
          @click="requestClose()"
        >
          Cancel
        </UButton>
        <UButton
          :loading="saving"
          :disabled="!changed"
          data-testid="save-order"
          @click="save"
        >
          Save order
        </UButton>
      </div>
    </template>
  </UModal>
</template>
