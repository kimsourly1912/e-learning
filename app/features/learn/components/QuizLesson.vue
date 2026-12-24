<script setup lang="ts">
import type { QuizResult, QuizView } from "#shared/contracts/quiz";
import { QUIZ_PASS_PERCENT } from "#shared/quizzes";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import QuestionField from "./QuestionField.vue";
import { emptyQuizDraft, toSubmitAnswers, unansweredCount } from "~/features/learn/utils/quiz-answers";
import type { QuizDraft } from "~/features/learn/utils/quiz-answers";
import { useKeptQuizzes } from "~/features/learn/utils/quiz-memory";

// A lesson quiz (plan M9): unlimited tries, no time limit, 70% to pass. The server sends the questions with choices
// shuffled and no answers, grades the try and says right or wrong per question with its explanation, never the
// correct answer (owner's decision, Dec 11, M9). Blanks count as wrong; the page asks before sending them. Every new
// try reads the quiz again, so the choices come in a new order.

const props = defineProps<{
  lessonId: string;
  /** This learner passed it before. */
  completed: boolean;
  /** The author's preview: graded, nothing saved. */
  preview: boolean;
}>();

const emit = defineEmits<{ completed: [] }>();
const rpc = useRpc();
const toast = useToast();
const kept = useKeptQuizzes();

const quiz = ref<QuizView | null>(null);
const draft = ref<QuizDraft>({});
const result = ref<QuizResult | null>(null);
const loading = ref(false);
const loadFailed = ref(false);
const submitting = ref(false);
const confirmOpen = ref(false);

/** Shows the kept quiz: the draft is the kept object, so every answer is kept as it is typed. */
function show() {
  const held = kept.value[props.lessonId];
  if (!held) return false;
  quiz.value = held.quiz;
  draft.value = held.draft;
  return true;
}

function forget() {
  kept.value = { ...kept.value, [props.lessonId]: undefined };
}

async function load() {
  loading.value = true;
  loadFailed.value = false;
  result.value = null;
  forget();
  try {
    const view = await rpc.quiz.get({ lessonId: props.lessonId });
    kept.value = { ...kept.value, [props.lessonId]: { quiz: view, draft: emptyQuizDraft(view.questions) } };
    show();
  } catch {
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (!show()) void load();
});

const unanswered = computed(() => (quiz.value ? unansweredCount({ questions: quiz.value.questions, draft: draft.value }) : 0));

function requestSubmit() {
  if (unanswered.value > 0) confirmOpen.value = true;
  else void submit();
}

async function submit() {
  if (!quiz.value) return;
  confirmOpen.value = false;
  submitting.value = true;
  try {
    const answers = toSubmitAnswers({ questions: quiz.value.questions, draft: draft.value });
    result.value = await rpc.quiz.submit({ lessonId: props.lessonId, answers });
    // Sent: the next visit starts a new try.
    forget();
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (result.value.passed && result.value.saved) emit("completed");
  } catch (error) {
    if (rpcErrorCode(error) === "QUIZ_CHANGED") {
      toast.add({ color: "warning", title: "This quiz was updated", description: "Here are the latest questions. Please answer again." });
      await load();
    } else if (rpcErrorCode(error) === "RATE_LIMITED") {
      // At most 10 tries a minute per learner (RATE_LIMIT_QUIZ). The answers stay on the page.
      toast.add({ color: "warning", title: "That's a lot of tries in a row", description: "Wait a minute, then send your answers again." });
    } else {
      toast.add({ color: "error", title: "Couldn't send your answers", description: `Please try again (${rpcErrorCode(error)}).` });
    }
  } finally {
    submitting.value = false;
  }
}

const resultsById = computed(() => new Map((result.value?.results ?? []).map((item) => [item.questionId, item])));
</script>

<template>
  <section data-testid="quiz-lesson">
    <LoadingSkeleton
      v-if="loading && !quiz"
      label="Loading the quiz"
      data-testid="quiz-loading"
    >
      <div class="mb-4 space-y-3 border border-default bg-default p-4">
        <USkeleton class="h-3 w-3/4 motion-reduce:animate-none" />
        <USkeleton class="h-1.5 w-full motion-reduce:animate-none" />
      </div>
      <div class="space-y-4">
        <div
          v-for="question in 2"
          :key="question"
          class="space-y-3 border border-default bg-default p-5"
        >
          <USkeleton class="h-4 w-2/3 motion-reduce:animate-none" />
          <div
            v-for="choice in 3"
            :key="choice"
            class="flex items-center gap-2"
          >
            <USkeleton class="size-4 shrink-0 motion-reduce:animate-none" />
            <USkeleton class="h-3 w-1/3 motion-reduce:animate-none" />
          </div>
        </div>
      </div>
    </LoadingSkeleton>
    <UAlert
      v-else-if="loadFailed"
      color="error"
      variant="subtle"
      title="Couldn't load the quiz."
      :actions="[{ label: 'Try again', onClick: load }]"
    />

    <template v-else-if="quiz">
      <UAlert
        v-if="completed && !result"
        class="mb-4"
        color="success"
        variant="subtle"
        icon="i-lucide-circle-check"
        title="You passed this quiz."
        description="You can take it again any time; it won't change your points."
        data-testid="quiz-already-passed"
      />

      <div
        v-if="result"
        class="mb-4 space-y-3"
        data-testid="quiz-result"
      >
        <UAlert
          :color="result.passed ? 'success' : 'warning'"
          variant="subtle"
          :icon="result.passed ? 'i-lucide-circle-check' : 'i-lucide-circle-x'"
          :title="result.passed ? `Passed: ${result.scorePercent}%` : `Not passed yet: ${result.scorePercent}%`"
          :description="`${result.correctCount} of ${result.questionCount} right. You need ${QUIZ_PASS_PERCENT}% to pass.${result.saved ? '' : ' Preview: nothing was saved.'}`"
          data-testid="quiz-score"
        />
        <UButton
          icon="i-lucide-rotate-ccw"
          :color="result.passed ? 'neutral' : 'primary'"
          :variant="result.passed ? 'outline' : 'solid'"
          label="Try again"
          :loading="loading"
          data-testid="quiz-retry"
          @click="load"
        />
      </div>

      <div
        v-else
        class="mb-4 border border-default bg-default p-4"
      >
        <p class="text-sm text-muted">
          {{ quiz.questions.length }} {{ quiz.questions.length === 1 ? "question" : "questions" }}. You need {{ QUIZ_PASS_PERCENT }}% to pass,
          and you can try as often as you like.
        </p>
        <!-- Position in the quiz: how many questions have an answer so far. -->
        <UProgress
          :model-value="quiz.questions.length - unanswered"
          :max="quiz.questions.length"
          color="secondary"
          size="sm"
          class="mt-3"
          aria-label="Questions answered"
        />
      </div>

      <ol class="space-y-4">
        <li
          v-for="(question, index) in quiz.questions"
          :key="question.id"
          class="border border-default bg-default p-5"
          :data-testid="`quiz-question-${index + 1}`"
          :data-type="question.type"
        >
          <p class="font-medium whitespace-pre-line">
            {{ index + 1 }}. {{ question.prompt }}
          </p>

          <QuestionField
            class="mt-3"
            :question="question"
            :entry="draft[question.id]"
            :disabled="!!result"
            @update:entry="(entry) => (draft[question.id] = entry)"
          />

          <div
            v-if="resultsById.get(question.id)"
            class="mt-4 space-y-1 border-l-2 pl-3"
            :class="resultsById.get(question.id)?.correct ? 'border-success' : 'border-error'"
            data-testid="question-result"
          >
            <p
              class="flex items-center gap-2 text-sm font-medium"
              :class="resultsById.get(question.id)?.correct ? 'text-success' : 'text-error'"
            >
              <UIcon
                :name="resultsById.get(question.id)?.correct ? 'i-lucide-circle-check' : 'i-lucide-circle-x'"
                class="size-4"
              />
              {{ resultsById.get(question.id)?.correct ? "Right" : "Wrong" }}
            </p>
            <p
              v-if="resultsById.get(question.id)?.explanation"
              class="text-sm text-muted whitespace-pre-line"
            >
              {{ resultsById.get(question.id)?.explanation }}
            </p>
          </div>
        </li>
      </ol>

      <div
        v-if="!result"
        class="mt-6"
      >
        <UButton
          icon="i-lucide-send"
          label="Submit answers"
          :loading="submitting"
          data-testid="quiz-submit"
          @click="requestSubmit"
        />
        <p
          v-if="preview"
          class="mt-2 text-sm text-muted"
        >
          Preview: your answers are graded, but nothing is saved.
        </p>
      </div>

      <UModal
        v-model:open="confirmOpen"
        title="Submit with unanswered questions?"
      >
        <template #body>
          <p data-testid="quiz-unanswered">
            {{ unanswered }} {{ unanswered === 1 ? "question is" : "questions are" }} unanswered. Submit anyway?
            Unanswered questions count as wrong.
          </p>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Keep answering"
              @click="confirmOpen = false"
            />
            <UButton
              label="Submit anyway"
              data-testid="quiz-submit-anyway"
              @click="submit"
            />
          </div>
        </template>
      </UModal>
    </template>
  </section>
</template>
