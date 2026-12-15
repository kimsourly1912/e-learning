<script setup lang="ts">
import type { ExamPoolView, QuestionView } from "#shared/contracts/question";
import type { QuestionInput } from "#shared/questions";
import { QUESTION_TYPE_LABELS } from "#shared/questions";
import { QuestionForm, useAuthorErrors } from "~/features/authoring";
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The course's final exam pool. Each question tests one section (learners who fail see their score per section).
// Each try draws the course's questions per try from this pool, so it must hold at least twice that many before
// the course can be published, and a published course refuses a remove that would take it below (server rule).
// A question edit sends the version its form was opened with; after a 409 the form keeps the author's edits and
// still sends the old version until the author reopens the question.

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Final exam · E-learning", robots: "noindex" });
const askConfirm = useConfirm();

const route = useRoute();
const courseId = String(route.params.id);
const { report, messageFor } = useAuthorErrors();

const pool = ref<ExamPoolView | null>(null);
const blocked = ref<string | null>(null);
const busy = ref(false);
const editing = ref<{ id: string; version: number; sectionId: string } | { newIn: string } | null>(null);
const conflict = ref(false);

const sectionItems = computed(() => (pool.value?.sections ?? []).map((section) => ({ label: section.title, value: section.id })));
const intro = computed(() => pool.value
  ? `Each try draws ${pool.value.examQuestionsPerTry} random questions from this pool, about one minute each, and learners need 70% to pass. Change the number per try in the course details.`
  : undefined);
const missing = computed(() => (pool.value ? Math.max(0, pool.value.minimum - pool.value.size) : 0));

async function load() {
  try {
    pool.value = await useRpc().question.examPool({ courseId });
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN" || code === "COURSE_NOT_FOUND") blocked.value = messageFor(error);
    else await report(error);
  }
}

function isEditing(question: QuestionView) {
  const target = editing.value;
  return target !== null && "id" in target && target.id === question.id;
}

function open(target: QuestionView | { newIn: string }) {
  conflict.value = false;
  editing.value = "newIn" in target ? target : { id: target.id, version: target.version, sectionId: target.sectionId ?? "" };
}

function close() {
  editing.value = null;
  conflict.value = false;
}

async function save(question: QuestionInput, sectionId: string | undefined) {
  const target = editing.value;
  if (!target || !sectionId) return;
  busy.value = true;
  try {
    if ("newIn" in target) await useRpc().question.create({ pool: "exam", sectionId, question });
    else await useRpc().question.update({ id: target.id, expectedVersion: target.version, question, sectionId });
    close();
    await load();
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") conflict.value = true;
    if (code === "QUESTION_NOT_FOUND" || code === "SECTION_NOT_FOUND") close();
    await load();
  } finally {
    busy.value = false;
  }
}

async function remove(question: QuestionView) {
  const confirmed = await askConfirm({
    title: "Remove this exam question?",
    description: `"${question.question.prompt}" will be removed from the exam pool.`,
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

onMounted(load);
</script>

<template>
  <UContainer class="max-w-4xl">
    <AuthorPageHeader
      title="Final exam questions"
      :description="intro"
      :back="{ to: `/author/courses/${courseId}`, label: 'Back to the course' }"
    />

    <UAlert
      v-if="blocked"
      color="warning"
      variant="subtle"
      :title="blocked"
    />
    <LoadingSkeleton
      v-else-if="!pool"
      label="Loading the exam questions"
      class="space-y-4"
      data-testid="exam-pool-loading"
    >
      <USkeleton class="h-16 w-full motion-reduce:animate-none" />
      <div
        v-for="section in 2"
        :key="section"
        class="border border-default bg-default"
      >
        <div class="flex items-center gap-2 border-b border-default px-4 py-3">
          <USkeleton class="h-5 w-1/3 motion-reduce:animate-none" />
          <USkeleton class="h-5 w-6 motion-reduce:animate-none" />
        </div>
        <div class="space-y-3 p-4">
          <div
            v-for="question in 2"
            :key="question"
            class="flex items-start gap-2 border border-default p-3"
          >
            <USkeleton class="h-4 flex-1 motion-reduce:animate-none" />
            <USkeleton class="h-5 w-20 motion-reduce:animate-none" />
            <USkeleton class="size-6 motion-reduce:animate-none" />
            <USkeleton class="size-6 motion-reduce:animate-none" />
          </div>
        </div>
      </div>
    </LoadingSkeleton>

    <template v-else>
      <UAlert
        :color="missing > 0 ? 'warning' : 'success'"
        variant="subtle"
        data-testid="pool-status"
        :title="`${pool.size} of at least ${pool.minimum} questions`"
        :description="missing > 0
          ? `Add ${missing} more before the course can be published.`
          : pool.minimumEnforced
            ? `The course is live, so the pool can't drop below ${pool.minimum}.`
            : 'The pool is big enough to publish.'"
      />

      <p
        v-if="pool.sections.length === 0"
        class="mt-4 border border-dashed border-default bg-default p-6 text-center text-sm text-muted"
      >
        Exam questions belong to a section. Add a section in the course outline first.
      </p>

      <section
        v-for="section in pool.sections"
        :key="section.id"
        class="mt-4 border border-default bg-default"
        :data-testid="`exam-section-${section.id}`"
      >
        <div class="flex items-center gap-2 border-b border-default px-4 py-3">
          <h2 class="min-w-0 text-base font-semibold break-words">
            {{ section.title }}
          </h2>
          <UBadge
            size="sm"
            variant="subtle"
            color="neutral"
            class="tabular-nums"
          >
            {{ section.questions.length }}
          </UBadge>
        </div>

        <div class="space-y-3 p-4">
          <div
            v-for="item in section.questions"
            :key="item.id"
          >
            <QuestionForm
              v-if="isEditing(item)"
              :initial="item.question"
              pool="exam"
              :section-items="sectionItems"
              :initial-section-id="section.id"
              :saving="busy"
              @save="save"
              @cancel="close"
            />
            <div
              v-else
              class="flex flex-wrap items-start gap-2 border border-default p-3 hover:border-accented"
            >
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
            </div>
            <UAlert
              v-if="conflict && isEditing(item)"
              class="mt-3"
              color="warning"
              variant="subtle"
              title="This question changed in another tab or window"
              description="Your edits are still in the form, but they can't be saved over the newer version. Copy anything you want to keep, then cancel and edit the question again to load the latest version."
            />
          </div>

          <QuestionForm
            v-if="editing && 'newIn' in editing && editing.newIn === section.id"
            pool="exam"
            :section-items="sectionItems"
            :initial-section-id="section.id"
            :saving="busy"
            submit-label="Add question"
            @save="save"
            @cancel="close"
          />
          <UButton
            v-else
            size="sm"
            variant="outline"
            icon="i-lucide-plus"
            :disabled="busy || editing !== null"
            @click="open({ newIn: section.id })"
          >
            Add a question to this section
          </UButton>
        </div>
      </section>
    </template>
  </UContainer>
</template>
