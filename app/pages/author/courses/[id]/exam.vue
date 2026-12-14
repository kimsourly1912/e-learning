<script setup lang="ts">
import type { ExamPoolView, QuestionView } from "#shared/contracts/question";
import type { QuestionInput } from "#shared/questions";
import { QUESTION_TYPE_LABELS } from "#shared/questions";
import { QuestionForm, useAuthorErrors } from "~/features/authoring";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The course's final exam pool. Each question tests one section (learners who fail see their score per section).
// Each try draws the course's questions per try from this pool, so it must hold at least twice that many before
// the course can be published, and a published course refuses a remove that would take it below (server rule).
// A question edit sends the version its form was opened with; after a 409 the form keeps the author's edits and
// still sends the old version until the author reopens the question.

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Final exam · E-learning", robots: "noindex" });

const route = useRoute();
const courseId = String(route.params.id);
const { report, messageFor } = useAuthorErrors();

const pool = ref<ExamPoolView | null>(null);
const blocked = ref<string | null>(null);
const busy = ref(false);
const editing = ref<{ id: string; version: number; sectionId: string } | { newIn: string } | null>(null);
const conflict = ref(false);

const sectionItems = computed(() => (pool.value?.sections ?? []).map((section) => ({ label: section.title, value: section.id })));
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
  if (!window.confirm(`Remove the exam question "${question.question.prompt}"?`)) return;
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
    <NuxtLink
      :to="`/author/courses/${courseId}`"
      class="text-sm text-muted hover:underline"
    >
      ← Back to the course
    </NuxtLink>

    <UAlert
      v-if="blocked"
      class="mt-6"
      color="warning"
      variant="subtle"
      :title="blocked"
    />
    <p
      v-else-if="!pool"
      class="mt-6 text-muted"
    >
      Loading…
    </p>

    <template v-else>
      <h1 class="mt-4 text-3xl font-semibold tracking-tight">
        Final exam questions
      </h1>
      <p class="mt-2 text-sm text-muted">
        Each try draws {{ pool.examQuestionsPerTry }} random questions from this pool, about one minute each, and
        learners need 70% to pass. Change the number per try in the course details.
      </p>

      <UAlert
        class="mt-4"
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
        class="mt-6 text-sm text-muted"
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
          <h2 class="text-base font-semibold">
            {{ section.title }}
          </h2>
          <span class="text-sm tabular-nums text-muted">{{ section.questions.length }}</span>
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
              class="flex flex-wrap items-start gap-2 border border-default p-3"
            >
              <p class="min-w-0 flex-1 whitespace-pre-line">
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
