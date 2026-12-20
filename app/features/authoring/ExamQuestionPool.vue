<script setup lang="ts">
import { useAuthorDraft } from "~/utils/author-leave";
import { useMediaQuery } from "@vueuse/core";
import type { ExamPoolView, QuestionView } from "#shared/contracts/question";
import { EXAM_PASS_PERCENT, EXAM_SECONDS_PER_QUESTION } from "#shared/exams";
import type { QuestionInput } from "#shared/questions";
import { QUESTION_TYPE_LABELS } from "#shared/questions";
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import QuestionForm from "./QuestionForm.vue";
import { useAuthorErrors } from "./useAuthorErrors";

const props = defineProps<{ courseId: string }>();
const emit = defineEmits<{
  /** A question was saved or removed: the update's version moved on (the page takes the new one). */
  saved: [];
}>();
const { question: rpc } = useRpc();
const { messageFor, report } = useAuthorErrors();
const askConfirm = useConfirm();
const toast = useToast();
const fullscreen = useMediaQuery("(width < 40rem)");
const formId = useId();
const form = useTemplateRef("questionForm");
const editorMessage = useTemplateRef("editorMessage");

const pool = ref<ExamPoolView>();
const loading = ref(false);
const loadError = ref<string>();
const unavailable = ref<string>();
const editing = ref<{ question?: QuestionView; sectionId: string }>();
const editorOpen = ref(false);
useAuthorDraft(() => editorOpen.value && !!form.value?.dirty);
const saving = ref(false);
const discarding = ref(false);
const saveError = ref<string>();
const conflict = ref<"changed" | "removed">();
const removal = ref<{ id: string; submitting: boolean }>();
const removeError = ref<{ id: string; message: string }>();
let focusId: string | undefined;

const coursePath = computed(() => `/author/courses/${props.courseId}`);
const sectionItems = computed(() => pool.value?.sections.map(({ id, title }) => ({ label: title, value: id })) ?? []);
const missing = computed(() => pool.value?.examEnabled ? Math.max(0, pool.value.minimum - pool.value.size) : 0);
const atMinimum = computed(() => pool.value?.minimumEnforced && pool.value.size <= pool.value.minimum);
const latestQuestion = computed(() => {
  const id = editing.value?.question?.id;
  return id ? pool.value?.sections.flatMap((section) => section.questions).find((question) => question.id === id) : undefined;
});
const orphanedRemoveError = computed(() => {
  const error = removeError.value;
  const found = pool.value?.sections.some((section) => section.questions.some(({ id }) => id === error?.id));
  return found ? undefined : error?.message;
});

async function load() {
  if (loading.value) return;
  loading.value = true;
  try {
    pool.value = await rpc.examPool({ courseId: props.courseId });
    loadError.value = undefined;
    if (conflict.value === "changed" && !latestQuestion.value) conflict.value = "removed";
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await report(error);
    else if (code === "FORBIDDEN" || code === "COURSE_NOT_FOUND") {
      unavailable.value = messageFor(error);
      pool.value = undefined;
      editorOpen.value = false;
    } else loadError.value = messageFor(error);
  } finally {
    loading.value = false;
  }
}

async function retryLoad() {
  await load();
  if (!loadError.value) focusList(undefined);
}

interface OpenEditorOptions { sectionId: string; question?: QuestionView }

function openEditor(options: OpenEditorOptions) {
  const { sectionId, question } = options;
  if (loading.value || removal.value || editing.value) return;
  focusId = question ? `exam-edit-${question.id}` : `exam-add-${sectionId}`;
  editing.value = { question, sectionId };
  conflict.value = undefined;
  saveError.value = undefined;
  editorOpen.value = true;
}

async function confirmDiscard(confirmLabel = "Discard changes") {
  if (!form.value?.dirty) return true;
  if (discarding.value) return false;
  discarding.value = true;
  try {
    return await askConfirm({ title: "Discard changes to this question?", description: "Your unsaved changes will be lost.", confirmLabel });
  } finally {
    discarding.value = false;
  }
}

async function requestClose(open = false) {
  if (!open && !saving.value && await confirmDiscard()) editorOpen.value = false;
}

function focusList(id: string | undefined) {
  const action = id && document.getElementById(id);
  if (action instanceof HTMLButtonElement && !action.disabled) action.focus();
  else document.getElementById("exam-question-pool")?.focus();
}

async function finishClose() {
  editing.value = undefined;
  await nextTick();
  focusList(focusId);
}

async function useLatestQuestion() {
  if (loadError.value || loading.value || !await confirmDiscard("Load latest version")) return;
  const question = latestQuestion.value;
  if (!question?.sectionId) return;
  editing.value = { question, sectionId: question.sectionId };
  conflict.value = undefined;
  saveError.value = undefined;
  await nextTick();
  document.getElementById(formId)?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
}

function applySavedQuestion(saved: QuestionView) {
  const current = pool.value;
  const destination = current?.sections.find((section) => section.id === saved.sectionId);
  if (!current || !destination) return;
  const source = current.sections.find((section) => section.questions.some(({ id }) => id === saved.id));
  if (source === destination) {
    destination.questions = destination.questions.map((item) => item.id === saved.id ? saved : item);
    return;
  }
  if (source) source.questions = source.questions.filter(({ id }) => id !== saved.id);
  else current.size++;
  destination.questions.push(saved);
}

interface SaveQuestionOptions { question: QuestionInput; sectionId: string | undefined }

async function save(options: SaveQuestionOptions) {
  const { question, sectionId } = options;
  const target = editing.value;
  if (!sectionId || !target || !editorOpen.value || saving.value || loading.value || conflict.value || discarding.value) return;
  saving.value = true;
  saveError.value = undefined;
  try {
    const original = target.question;
    const saved = original
      ? await rpc.update({ id: original.id, expectedVersion: original.version, question, sectionId })
      : await rpc.create({ pool: "exam", sectionId, question });
    applySavedQuestion(saved);
    emit("saved");
    if (removeError.value?.id === saved.id) removeError.value = undefined;
    focusId = `exam-edit-${saved.id}`;
    editorOpen.value = false;
    toast.add({ title: original ? "Question saved" : "Question added" });
    await load();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await report(error);
    else {
      if (code === "VERSION_CONFLICT") conflict.value = "changed";
      else if (code === "QUESTION_NOT_FOUND") conflict.value = "removed";
      else saveError.value = messageFor(error);
      if (conflict.value || code === "SECTION_NOT_FOUND") await load();
      await nextTick();
      editorMessage.value?.focus();
    }
  } finally {
    saving.value = false;
    if (!editorOpen.value && !editing.value && document.activeElement?.id === "exam-question-pool") focusList(focusId);
  }
}

async function remove(question: QuestionView) {
  if (loading.value || removal.value || editing.value || atMinimum.value) return;
  removal.value = { id: question.id, submitting: false };
  try {
    const confirmed = await askConfirm({
      title: "Remove this exam question?",
      description: `“${question.question.prompt}” will be removed from the exam pool.`,
      confirmLabel: "Remove question",
    });
    if (!confirmed) return;
    removal.value.submitting = true;
    removeError.value = undefined;
    await rpc.remove({ id: question.id, expectedVersion: question.version });
    emit("saved");
    const section = pool.value?.sections.find(({ id }) => id === question.sectionId);
    if (pool.value && section) {
      section.questions = section.questions.filter(({ id }) => id !== question.id);
      pool.value.size--;
    }
    toast.add({ title: "Question removed" });
    await load();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await report(error);
    else {
      removeError.value = { id: question.id, message: messageFor(error) };
      if (code === "VERSION_CONFLICT" || code === "QUESTION_NOT_FOUND" || code === "EXAM_POOL_TOO_SMALL") await load();
    }
  } finally {
    removal.value = undefined;
    await nextTick();
    const id = document.getElementById(`exam-remove-${question.id}`) ? `exam-remove-${question.id}` : `exam-add-${question.sectionId}`;
    focusList(id);
  }
}

onMounted(load);
</script>

<template>
  <UContainer class="max-w-4xl">
    <AuthorPageHeader
      title="Final exam questions"
      :back="{ to: coursePath, label: 'Back to the course' }"
    >
      <template #actions>
        <UButton
          v-if="pool"
          :to="`${coursePath}?tab=exam`"
          color="neutral"
          variant="outline"
          icon="i-lucide-settings"
        >
          Exam settings
        </UButton>
      </template>
    </AuthorPageHeader>

    <div id="exam-question-pool" tabindex="-1" class="space-y-5">
      <UAlert v-if="unavailable" color="warning" variant="subtle" :title="unavailable" />
      <UAlert
        v-if="loadError && !unavailable"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="pool ? 'Could not refresh the question pool' : 'Could not load the question pool'"
        :description="loadError"
        role="alert"
        data-testid="exam-pool-error"
      >
        <template #actions>
          <UButton color="neutral" variant="outline" :loading="loading" :disabled="saving || !!removal" @click="retryLoad">
            {{ pool ? "Retry refresh" : "Retry" }}
          </UButton>
        </template>
      </UAlert>

      <LoadingSkeleton
        v-if="!pool && !loadError && !unavailable"
        label="Loading the exam questions"
        class="space-y-5"
        data-testid="exam-pool-loading"
      >
        <div class="space-y-3 border border-default bg-default p-5">
          <USkeleton class="h-7 w-32 motion-reduce:animate-none" />
          <USkeleton class="h-4 w-3/4 motion-reduce:animate-none" />
        </div>
        <div v-for="section in 2" :key="section" class="divide-y divide-default border border-default bg-default">
          <div class="flex items-center justify-between gap-4 p-4">
            <USkeleton class="h-5 w-1/3 motion-reduce:animate-none" />
            <USkeleton class="h-9 w-28 motion-reduce:animate-none" />
          </div>
          <div v-for="question in 2" :key="question" class="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
            <USkeleton class="h-4 w-3/4 motion-reduce:animate-none" />
            <USkeleton class="h-7 w-40 motion-reduce:animate-none" />
          </div>
        </div>
      </LoadingSkeleton>

      <template v-if="pool">
        <section aria-label="Question pool summary" class="space-y-3 border border-default bg-default p-5" data-testid="pool-status">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 class="text-xl font-semibold tabular-nums">{{ pool.size }} {{ pool.size === 1 ? "question" : "questions" }}</h2>
            <span v-if="pool.examEnabled" class="text-sm text-muted tabular-nums">Minimum {{ pool.minimum }}</span>
          </div>
          <p v-if="pool.examEnabled" class="text-sm text-muted tabular-nums">
            {{ pool.examQuestionsPerTry }} random questions per try · {{ EXAM_SECONDS_PER_QUESTION / 60 }} min per question · {{ EXAM_PASS_PERCENT }}% to pass
          </p>
          <p v-else class="text-sm text-muted" data-testid="pool-exam-off">
            The final exam is off, so these questions aren't used. They are kept if you turn the exam on.
          </p>
          <div v-if="missing" class="space-y-2">
            <UProgress :model-value="pool.size" :max="pool.minimum" color="secondary" aria-label="Questions added toward the pool minimum" />
            <p class="text-sm">Add {{ missing }} more {{ missing === 1 ? "question" : "questions" }} before publishing.</p>
          </div>
          <p v-if="atMinimum" id="exam-remove-limit" class="flex items-start gap-2 text-sm">
            <UIcon name="i-lucide-info" class="mt-0.5 size-4 shrink-0" />
            Add a question before removing one. This pool must keep at least {{ pool.minimum }} questions.
          </p>
        </section>

        <UAlert v-if="orphanedRemoveError" color="error" variant="subtle" :title="orphanedRemoveError" role="alert" />
        <section v-if="pool.sections.length === 0" class="space-y-3 border border-default bg-default p-5">
          <h2 class="font-semibold">Add a course section first</h2>
          <p class="text-sm text-muted">Each exam question belongs to a section.</p>
          <UButton :to="coursePath" color="neutral" variant="outline">Go to course outline</UButton>
        </section>

        <section
          v-for="section in pool.sections"
          :key="section.id"
          :aria-labelledby="`exam-section-title-${section.id}`"
          class="min-w-0 border border-default bg-default"
          :data-testid="`exam-section-${section.id}`"
        >
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-default px-4 py-3">
            <div class="min-w-0">
              <h2 :id="`exam-section-title-${section.id}`" class="font-semibold wrap-anywhere">{{ section.title }}</h2>
              <p class="text-sm text-muted tabular-nums">{{ section.questions.length }} {{ section.questions.length === 1 ? "question" : "questions" }}</p>
            </div>
            <UButton
              :id="`exam-add-${section.id}`"
              color="neutral"
              variant="outline"
              icon="i-lucide-plus"
              :disabled="loading || !!removal"
              @click="openEditor({ sectionId: section.id })"
            >
              Add question
            </UButton>
          </div>

          <p v-if="section.questions.length === 0" class="p-4 text-sm text-muted">This section has no exam questions yet.</p>
          <ul v-else class="divide-y divide-default">
            <li v-for="item in section.questions" :key="item.id" class="px-4 py-2" :data-testid="`exam-question-${item.id}`">
              <div class="grid items-baseline gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto]">
                <p :id="`exam-prompt-${item.id}`" class="min-w-0 text-sm whitespace-pre-line wrap-anywhere">{{ item.question.prompt }}</p>
                <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <UBadge color="neutral" variant="subtle" size="sm">{{ QUESTION_TYPE_LABELS[item.question.type] }}</UBadge>
                  <div class="flex flex-wrap items-center gap-1">
                    <UButton
                      :id="`exam-edit-${item.id}`"
                      color="neutral"
                      variant="ghost"
                      size="sm"
                      icon="i-lucide-pencil"
                      aria-label="Edit question"
                      title="Edit question"
                      :aria-describedby="`exam-prompt-${item.id}`"
                      :disabled="loading || !!removal"
                      @click="openEditor({ sectionId: section.id, question: item })"
                    />
                    <UButton
                      :id="`exam-remove-${item.id}`"
                      color="error"
                      variant="ghost"
                      size="sm"
                      icon="i-lucide-trash-2"
                      :aria-label="removal?.id === item.id && removal.submitting ? 'Removing…' : 'Remove question'"
                      title="Remove question"
                      :aria-describedby="atMinimum ? 'exam-remove-limit' : `exam-prompt-${item.id}`"
                      :disabled="atMinimum || loading || !!removal"
                      :loading="removal?.id === item.id && removal.submitting"
                      @click="remove(item)"
                    />
                  </div>
                </div>
              </div>
              <UAlert v-if="removeError?.id === item.id" class="mt-2" color="error" variant="subtle" :title="removeError.message" role="alert" />
            </li>
          </ul>
        </section>
      </template>
    </div>

    <UModal
      :open="editorOpen"
      :title="editing?.question ? 'Edit exam question' : 'Add exam question'"
      :fullscreen="fullscreen"
      :dismissible="!saving && !discarding"
      :close="{ disabled: saving || discarding }"
      :ui="{
        content: 'sm:max-w-2xl sm:rounded-none sm:shadow-none motion-reduce:animate-none',
        overlay: 'motion-reduce:animate-none',
        body: 'min-h-0 overscroll-contain',
        footer: 'shrink-0 justify-end gap-2',
      }"
      @update:open="requestClose"
      @after:leave="finishClose"
    >
      <template #body>
        <QuestionForm
          v-if="editing"
          :key="editing.question?.version"
          ref="questionForm"
          :form-id="formId"
          :initial="editing.question?.question"
          pool="exam"
          :section-items="sectionItems"
          :initial-section-id="editing.sectionId"
          :saving="saving"
          :save-blocked="!!conflict || discarding"
          @save="(question, sectionId) => save({ question, sectionId })"
        />
        <div v-if="saveError || conflict" ref="editorMessage" tabindex="-1" class="mt-4">
          <UAlert v-if="saveError" color="error" variant="subtle" title="Could not save the question" :description="saveError" role="alert" />
          <UAlert
            v-if="conflict"
            color="warning"
            variant="subtle"
            role="alert"
            :title="conflict === 'changed' ? 'This question changed in another tab' : 'This question was removed'"
            :description="conflict === 'changed'
              ? 'Your draft is still here. Copy anything you want to keep before loading the latest version.'
              : 'Your draft is still here if you want to copy it before closing.'"
          >
            <template v-if="conflict === 'changed'" #actions>
              <UButton v-if="loadError" color="neutral" variant="outline" :loading="loading" :disabled="saving || discarding" @click="load">Retry refresh</UButton>
              <UButton v-else-if="latestQuestion" color="neutral" variant="outline" :disabled="saving || loading || discarding" @click="useLatestQuestion">
                Load latest version
              </UButton>
            </template>
          </UAlert>
        </div>
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :disabled="saving || discarding"
          @click="requestClose()"
        >
          Cancel
        </UButton>
        <UButton
          type="submit"
          :form="formId"
          :loading="saving"
          :disabled="!!conflict || loading || discarding"
        >
          {{ saving ? "Saving…" : editing?.question ? "Save question" : "Add question" }}
        </UButton>
      </template>
    </UModal>
  </UContainer>
</template>
