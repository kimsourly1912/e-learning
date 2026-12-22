<script setup lang="ts">
import { useAuthorDraft, useConfirmDiscard } from "~/utils/author-leave";
import type { LessonQuizView, QuestionView } from "#shared/contracts/question";
import type { QuestionInput } from "#shared/questions";
import { QUESTION_TYPE_LABELS } from "#shared/questions";
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import QuestionForm from "./QuestionForm.vue";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";

// A quiz lesson's questions: add, edit, remove and reorder. A question edit sends the version the form was opened
// with. On a 409 the form stays open with the author's edits and a warning; saving again still sends the old
// version (so it can't overwrite the newer question) until the author reopens the question to load the latest.
// A reorder is guarded by the lesson version (it covers the question order), so the parent page hears the new
// lesson version through `lessonVersion` and can adopt it. The other way round, the page tells this editor about its own
// save through `adoptLessonVersion`.

const props = defineProps<{ lessonId: string }>();
const askConfirm = useConfirm();
const askDiscard = useConfirmDiscard();
const emit = defineEmits<{
  lessonVersion: [previous: number, next: number];
}>();
const { report } = useAuthorErrors();

const quiz = ref<LessonQuizView | null>(null);
const busy = ref(false);
/** The question being edited ("new" for a new one), with the version its form was opened at. */
const editing = ref<{ id: string; version: number } | "new" | null>(null);
const conflict = ref(false);
const questionForms = useTemplateRef<InstanceType<typeof QuestionForm>[]>("questionForms");
const newQuestionForm = useTemplateRef<InstanceType<typeof QuestionForm>>("newQuestionForm");
const questionDirty = computed(() => newQuestionForm.value?.dirty || questionForms.value?.some((form) => form.dirty));
useAuthorDraft(() => !!questionDirty.value);

async function load() {
  try {
    quiz.value = await useRpc().question.listForLesson({ lessonId: props.lessonId });
  } catch (error) {
    await report(error);
  }
}

function open(question: QuestionView | "new") {
  conflict.value = false;
  editing.value = question === "new" ? "new" : { id: question.id, version: question.version };
}

function close() {
  editing.value = null;
  conflict.value = false;
}

async function requestClose() {
  if (!busy.value && (!questionDirty.value || await askDiscard())) close();
}

async function save(question: QuestionInput) {
  const target = editing.value;
  if (!target) return;
  busy.value = true;
  try {
    if (target === "new") await useRpc().question.create({ pool: "lesson", lessonId: props.lessonId, question });
    else await useRpc().question.update({ id: target.id, expectedVersion: target.version, question });
    close();
    await load();
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") conflict.value = true;
    if (code === "QUESTION_NOT_FOUND") close();
    if (code === "VERSION_CONFLICT" || code === "QUESTION_NOT_FOUND") await load();
  } finally {
    busy.value = false;
  }
}

async function remove(question: QuestionView) {
  const confirmed = await askConfirm({
    title: "Remove this question?",
    description: `"${question.question.prompt}" will be removed from the quiz.`,
    confirmLabel: "Remove question",
  });
  if (!confirmed) return;
  busy.value = true;
  try {
    await useRpc().question.remove({ id: question.id, expectedVersion: question.version });
  } catch (error) {
    await report(error);
  } finally {
    busy.value = false;
    await load();
  }
}

interface MoveOptions {
  index: number;
  offset: number;
}

async function move(options: MoveOptions) {
  const { index, offset } = options;
  const current = quiz.value;
  if (!current) return;
  const ids = current.questions.map((question) => question.id);
  const [id] = ids.splice(index, 1);
  if (id === undefined) return;
  ids.splice(index + offset, 0, id);
  busy.value = true;
  try {
    const next = await useRpc().question.reorder({ lessonId: props.lessonId, expectedVersion: current.lessonVersion, questionIds: ids });
    emit("lessonVersion", current.lessonVersion, next.lessonVersion);
    quiz.value = next;
  } catch (error) {
    const code = rpcErrorCode(error);
    await report(error);
    if (code === "VERSION_CONFLICT") await load();
  } finally {
    busy.value = false;
  }
}

/**
 * This tab saved the lesson's own fields, which raises the version a reorder sends. Taken only if the questions were read
 * at the version that save sent: otherwise another tab may have changed them, and the next reorder must get its 409.
 */
function adoptLessonVersion(change: { previous: number; next: number }) {
  const { previous, next } = change;
  if (quiz.value?.lessonVersion === previous) quiz.value = { ...quiz.value, lessonVersion: next };
}

defineExpose({ load, adoptLessonVersion });
onMounted(load);
</script>

<template>
  <section
    class="space-y-4"
    data-testid="quiz-questions"
  >
    <div class="flex items-center gap-3">
      <h2 class="text-base font-semibold">
        Questions
      </h2>
      <UBadge
        v-if="quiz"
        size="sm"
        variant="subtle"
        color="neutral"
        class="tabular-nums"
      >
        {{ quiz.questions.length }}
      </UBadge>
    </div>
    <p class="text-sm text-muted">
      Learners need 70% to pass. They see the explanations after each try. A quiz needs at least one question
      before the course can be published.
    </p>

    <LoadingSkeleton
      v-if="!quiz"
      label="Loading the questions"
      class="space-y-4"
      data-testid="quiz-questions-loading"
    >
      <div
        v-for="question in 2"
        :key="question"
        class="flex items-start gap-2 border border-default bg-default p-4"
      >
        <USkeleton class="size-6 shrink-0 motion-reduce:animate-none" />
        <USkeleton class="h-4 flex-1 motion-reduce:animate-none" />
        <USkeleton class="h-5 w-20 motion-reduce:animate-none" />
        <USkeleton class="size-6 motion-reduce:animate-none" />
        <USkeleton class="size-6 motion-reduce:animate-none" />
      </div>
    </LoadingSkeleton>
    <template v-else>
      <div
        v-for="(item, index) in quiz.questions"
        :key="item.id"
        class="border border-default bg-default p-4"
        :data-testid="`question-${index}`"
      >
        <QuestionForm
          v-if="editing !== null && editing !== 'new' && editing.id === item.id"
          ref="questionForms"
          :initial="item.question"
          pool="lesson"
          :saving="busy"
          @save="save"
          @cancel="requestClose"
        />
        <div
          v-else
          class="flex flex-wrap items-start gap-2"
        >
          <span class="flex size-6 shrink-0 items-center justify-center border border-default bg-muted text-xs font-medium tabular-nums">{{ index + 1 }}</span>
          <p class="min-w-0 flex-1 whitespace-pre-line break-words">
            {{ item.question.prompt }}
          </p>
          <UBadge
            size="sm"
            variant="subtle"
            color="neutral"
          >
            {{ QUESTION_TYPE_LABELS[item.question.type] }}
          </UBadge>
          <span class="flex items-center gap-1">
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-arrow-up"
              aria-label="Move question up"
              :disabled="busy || index === 0"
              @click="move({ index, offset: -1 })"
            />
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-arrow-down"
              aria-label="Move question down"
              :disabled="busy || index === quiz.questions.length - 1"
              @click="move({ index, offset: 1 })"
            />
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-pencil"
              aria-label="Edit question"
              :disabled="busy || editing !== null"
              @click="open(item)"
            />
            <UButton
              size="xs"
              variant="ghost"
              color="error"
              icon="i-lucide-trash-2"
              aria-label="Remove question"
              :disabled="busy"
              @click="remove(item)"
            />
          </span>
        </div>
        <UAlert
          v-if="conflict && editing !== null && editing !== 'new' && editing.id === item.id"
          class="mt-3"
          color="warning"
          variant="subtle"
          title="This question changed in another tab or window"
          description="Your edits are still in the form, but they can't be saved over the newer version. Copy anything you want to keep, then cancel and edit the question again to load the latest version."
        />
      </div>

      <div
        v-if="editing === 'new'"
        class="border border-default bg-default p-4"
      >
        <QuestionForm
          ref="newQuestionForm"
          pool="lesson"
          :saving="busy"
          submit-label="Add question"
          @save="save"
          @cancel="requestClose"
        />
      </div>
      <UButton
        v-else
        icon="i-lucide-plus"
        :disabled="busy || editing !== null"
        @click="open('new')"
      >
        Add a question
      </UButton>
    </template>
  </section>
</template>
