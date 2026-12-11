<script setup lang="ts">
import type { QuizAnswer, QuizQuestion, QuizResult, QuizView } from "#shared/contracts/quiz";
import { QUIZ_PASS_PERCENT, QUIZ_TYPED_ANSWER_MAX } from "#shared/quizzes";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { emptyQuizDraft, toSubmitAnswers, unansweredCount } from "./quiz-answers";
import type { QuizDraft } from "./quiz-answers";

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

const quiz = ref<QuizView | null>(null);
const draft = ref<QuizDraft>({});
const result = ref<QuizResult | null>(null);
const loading = ref(false);
const loadFailed = ref(false);
const submitting = ref(false);
const confirmOpen = ref(false);

async function load() {
  loading.value = true;
  loadFailed.value = false;
  result.value = null;
  try {
    quiz.value = await rpc.quiz.get({ lessonId: props.lessonId });
    draft.value = emptyQuizDraft(quiz.value.questions);
  } catch {
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

onMounted(load);

const unanswered = computed(() => (quiz.value ? unansweredCount(quiz.value.questions, draft.value) : 0));

function requestSubmit() {
  if (unanswered.value > 0) confirmOpen.value = true;
  else void submit();
}

async function submit() {
  if (!quiz.value) return;
  confirmOpen.value = false;
  submitting.value = true;
  try {
    const answers = toSubmitAnswers(quiz.value.questions, draft.value);
    result.value = await rpc.quiz.submit({ lessonId: props.lessonId, answers });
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

function choiceItems(question: Extract<QuizQuestion, { choices: unknown }>) {
  return question.choices.map((choice) => ({ label: choice.text, value: choice.id }));
}

const TRUE_FALSE_ITEMS = [{ label: "True", value: "true" }, { label: "False", value: "false" }];

function move(questionId: string, index: number, by: -1 | 1) {
  const entry = draft.value[questionId];
  if (entry?.type !== "ordering") return;
  const items = [...entry.itemIds];
  const target = index + by;
  if (target < 0 || target >= items.length) return;
  [items[index], items[target]] = [items[target]!, items[index]!];
  draft.value[questionId] = { type: "ordering", itemIds: items };
}

function itemText(question: Extract<QuizQuestion, { type: "ordering" }>, id: string) {
  return question.items.find((item) => item.id === id)?.text ?? "";
}

// v-model helpers per type. The draft keeps the learner's raw input; toSubmitAnswers turns it into answers.
function draftOf<T extends QuizAnswer["type"]>(questionId: string, type: T) {
  const entry = draft.value[questionId];
  return entry?.type === type ? (entry as Extract<QuizDraft[string], { type: T }>) : undefined;
}
</script>

<template>
  <section data-testid="quiz-lesson">
    <p
      v-if="loading && !quiz"
      class="text-sm text-muted"
    >
      Loading the quiz…
    </p>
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
        class="mb-6"
        color="success"
        variant="subtle"
        icon="i-lucide-circle-check"
        title="You passed this quiz."
        description="You can take it again any time; it won't change your points."
        data-testid="quiz-already-passed"
      />

      <div
        v-if="result"
        class="mb-6 space-y-3"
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

      <p
        v-else
        class="mb-6 text-sm text-muted"
      >
        {{ quiz.questions.length }} {{ quiz.questions.length === 1 ? "question" : "questions" }}. You need {{ QUIZ_PASS_PERCENT }}% to pass,
        and you can try as often as you like.
      </p>

      <ol class="space-y-6">
        <li
          v-for="(question, index) in quiz.questions"
          :key="question.id"
          class="rounded-lg border border-default p-4"
          :data-testid="`quiz-question-${index + 1}`"
          :data-type="question.type"
        >
          <p class="font-medium whitespace-pre-line">
            {{ index + 1 }}. {{ question.prompt }}
          </p>

          <fieldset
            class="mt-3"
            :disabled="!!result"
          >
            <URadioGroup
              v-if="question.type === 'single'"
              :model-value="draftOf(question.id, 'single')?.choiceId"
              :items="choiceItems(question)"
              @update:model-value="(value) => (draft[question.id] = { type: 'single', choiceId: String(value) })"
            />
            <UCheckboxGroup
              v-else-if="question.type === 'multi'"
              :model-value="draftOf(question.id, 'multi')?.choiceIds ?? []"
              :items="choiceItems(question)"
              @update:model-value="(value) => (draft[question.id] = { type: 'multi', choiceIds: (value as string[]).map(String) })"
            />
            <URadioGroup
              v-else-if="question.type === 'true_false'"
              :model-value="draftOf(question.id, 'true_false')?.value"
              :items="TRUE_FALSE_ITEMS"
              orientation="horizontal"
              @update:model-value="(value) => (draft[question.id] = { type: 'true_false', value: String(value) as 'true' | 'false' })"
            />
            <UInput
              v-else-if="question.type === 'fill_blank'"
              :model-value="draftOf(question.id, 'fill_blank')?.text ?? ''"
              :maxlength="QUIZ_TYPED_ANSWER_MAX"
              placeholder="Your answer"
              aria-label="Your answer"
              class="w-full max-w-sm"
              @update:model-value="(value) => (draft[question.id] = { type: 'fill_blank', text: String(value) })"
            />
            <div
              v-else-if="question.type === 'matching'"
              class="space-y-2"
            >
              <div
                v-for="left in question.left"
                :key="left.id"
                class="grid items-center gap-2 sm:grid-cols-[1fr_16rem]"
              >
                <span>{{ left.text }}</span>
                <USelect
                  :model-value="draftOf(question.id, 'matching')?.pairs[left.id]"
                  :items="question.right.map((right) => ({ label: right.text, value: right.id }))"
                  placeholder="Choose a match"
                  :aria-label="`Match for ${left.text}`"
                  @update:model-value="(value) => {
                    const entry = draftOf(question.id, 'matching');
                    draft[question.id] = { type: 'matching', pairs: { ...(entry?.pairs ?? {}), [left.id]: String(value) } };
                  }"
                />
              </div>
            </div>
            <ol
              v-else-if="question.type === 'ordering'"
              class="space-y-2"
            >
              <li
                v-for="(itemId, position) in draftOf(question.id, 'ordering')?.itemIds ?? []"
                :key="itemId"
                class="flex items-center gap-2 rounded border border-default px-3 py-2"
                data-testid="ordering-item"
              >
                <span class="w-6 text-sm text-muted">{{ position + 1 }}.</span>
                <span class="flex-1">{{ itemText(question, itemId) }}</span>
                <UButton
                  icon="i-lucide-arrow-up"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :disabled="!!result || position === 0"
                  :aria-label="`Move ${itemText(question, itemId)} up`"
                  @click="move(question.id, position, -1)"
                />
                <UButton
                  icon="i-lucide-arrow-down"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :disabled="!!result || position === question.items.length - 1"
                  :aria-label="`Move ${itemText(question, itemId)} down`"
                  @click="move(question.id, position, 1)"
                />
              </li>
            </ol>
          </fieldset>

          <div
            v-if="resultsById.get(question.id)"
            class="mt-3 space-y-1"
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
