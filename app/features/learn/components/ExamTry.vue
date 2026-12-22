<script setup lang="ts">
import type { ExamOpenTry, ExamQuestion, ExamView } from "#shared/contracts/exam";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { clockOffset, formatClock, secondsLeft } from "~/features/learn/utils/exam-clock";
import { createExamSaver } from "~/features/learn/utils/exam-saves";
import QuestionField from "./QuestionField.vue";
import { draftFromAnswer, toAnswer } from "~/features/learn/utils/quiz-answers";
import type { QuizDraft, QuizDraftEntry } from "~/features/learn/utils/quiz-answers";

// An open exam try (plan M10). Every change is saved at once (typed answers after a short pause), so a reload or a
// lost connection keeps them; the server takes answers until deadline + 30 seconds and grades only what it saved.
// A save that fails is sent again every few seconds in the background and before the try is sent; the learner sends only once the server holds every answer
// (exam-saves.ts), except when time is up.
// The countdown runs on the server's clock. At 0 the page sends the try; if the page is closed instead, the server
// closes it at the deadline with the saved answers.

const props = defineProps<{
  courseId: string;
  openTry: ExamOpenTry;
  serverNow: number;
}>();

const emit = defineEmits<{
  /** The try was graded: the new exam view. */
  finished: [view: ExamView];
  /** The try is closed or gone on the server: read the exam again. */
  closed: [];
}>();

const rpc = useRpc();
const toast = useToast();
const TYPING_PAUSE_MS = 800;

const draft = ref<QuizDraft>({});
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const submitting = ref(false);
const confirmOpen = ref(false);
let closedReported = false;

for (const question of props.openTry.questions) {
  draft.value[String(question.position)] = draftFromAnswer({ question, answer: question.answer });
}

function answerOf(question: ExamQuestion) {
  return toAnswer({ question, entry: draft.value[String(question.position)] });
}

function reportClosed() {
  if (closedReported) return;
  closedReported = true;
  emit("closed");
}

const saver = createExamSaver({
  saved: props.openTry.questions.map((question) => ({ position: question.position, answer: question.answer })),
  send: ({ position, answer }) => rpc.exam.saveAnswer({ tryId: props.openTry.id, position, answer }),
  isClosedError: (error) => rpcErrorCode(error) === "EXAM_TRY_CLOSED",
  isRateLimitError: (error) => rpcErrorCode(error) === "RATE_LIMITED",
  onClosed: reportClosed,
});
const { savingCount, failedCount } = saver;

interface OnChangeOptions {
  question: ExamQuestion;
  entry: QuizDraftEntry;
}

function onChange(options: OnChangeOptions) {
  const { question, entry } = options;
  draft.value[String(question.position)] = entry;
  const timer = timers.get(question.position);
  if (timer) clearTimeout(timer);
  timers.delete(question.position);
  if (entry.type === "fill_blank") {
    timers.set(question.position, setTimeout(() => {
      timers.delete(question.position);
      void saver.save({ position: question.position, answer: answerOf(question) });
    }, TYPING_PAUSE_MS));
  } else {
    void saver.save({ position: question.position, answer: answerOf(question) });
  }
}

/** Sends every answer the server doesn't hold yet, waiting typed ones and failed saves included, and waits. */
function flush() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  return saver.flush(props.openTry.questions.map((question) => ({ position: question.position, answer: answerOf(question) })));
}

const unanswered = computed(() => props.openTry.questions.filter((question) => answerOf(question) === null).length);

function requestSubmit() {
  if (unanswered.value > 0) confirmOpen.value = true;
  else void submit();
}

/** Sends the try. `timeUp`: the countdown reached 0, so it goes even with answers the server doesn't hold. */
async function submit(options: { timeUp?: boolean } = {}) {
  if (submitting.value) return;
  confirmOpen.value = false;
  submitting.value = true;
  try {
    const { unsaved, closed } = await flush();
    if (closed) {
      submitting.value = false;
      return;
    }
    if (unsaved > 0 && !options.timeUp) {
      toast.add({
        color: "warning",
        title: `${unsaved} ${unsaved === 1 ? "answer isn't" : "answers aren't"} saved`,
        description: "Check your connection, then send the exam again. Nothing was sent.",
      });
      submitting.value = false;
      return;
    }
    const view = await rpc.exam.submit({ courseId: props.courseId, tryId: props.openTry.id });
    window.scrollTo({ top: 0, behavior: "smooth" });
    emit("finished", view);
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "EXAM_TRY_NOT_FOUND" || code === "EXAM_TRY_CLOSED") reportClosed();
    else toast.add({ color: "error", title: "Couldn't send the exam", description: `Your saved answers are kept. Please try again (${code}).` });
    submitting.value = false;
  }
}

// The countdown, on the server's clock.
const offset = clockOffset({ serverNow: props.serverNow, deviceNow: Date.now() });
const left = ref(secondsLeft({ deadlineAt: props.openTry.deadlineAt, offset, deviceNow: Date.now() }));
let ticker: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  ticker = setInterval(() => {
    left.value = secondsLeft({ deadlineAt: props.openTry.deadlineAt, offset, deviceNow: Date.now() });
    if (left.value === 0 && !submitting.value) {
      if (ticker) clearInterval(ticker);
      void submit({ timeUp: true });
    }
  }, 1000);
});

onBeforeUnmount(() => {
  saver.stop();
  if (ticker) clearInterval(ticker);
  for (const timer of timers.values()) clearTimeout(timer);
});

const lowTime = computed(() => left.value <= 60);
</script>

<template>
  <section data-testid="exam-try">
    <div class="sticky top-[57px] z-10 mb-4 border border-default bg-default">
      <div class="flex items-center justify-between gap-4 px-4 py-3">
        <p class="text-sm tabular-nums">
          Try {{ openTry.tryNumber }} · {{ openTry.questions.length }} questions
        </p>
        <p
          class="flex items-center gap-2 text-lg font-semibold tabular-nums"
          :class="lowTime ? 'text-error' : ''"
          role="timer"
          aria-label="Time left"
          data-testid="exam-timer"
        >
          <UIcon
            name="i-lucide-timer"
            class="size-5"
          />
          {{ formatClock(left) }}
        </p>
      </div>
      <p
        v-if="left < 60"
        class="px-4 pb-2 text-sm text-error"
        data-testid="exam-low-time"
      >
        Less than a minute left.
      </p>
      <!-- Position in the exam: how many questions have an answer so far. -->
      <UProgress
        :model-value="openTry.questions.length - unanswered"
        :max="openTry.questions.length"
        color="secondary"
        size="xs"
        aria-label="Questions answered"
      />
    </div>

    <UAlert
      v-if="failedCount > 0"
      class="mb-4"
      color="warning"
      variant="subtle"
      title="Some answers aren't saved yet"
      description="We keep trying in the background. Check your connection. Sending the exam tries them again first."
      data-testid="exam-save-failed"
    />

    <ol class="space-y-4">
      <li
        v-for="question in openTry.questions"
        :key="question.position"
        class="border border-default bg-default p-5"
        :data-testid="`exam-question-${question.position}`"
        :data-type="question.type"
      >
        <p class="font-medium whitespace-pre-line">
          {{ question.position }}. {{ question.prompt }}
        </p>
        <QuestionField
          class="mt-3"
          :question="question"
          :entry="draft[String(question.position)]"
          :disabled="submitting"
          @update:entry="(entry) => onChange({ question, entry })"
        />
      </li>
    </ol>

    <div class="mt-4 flex items-center gap-4">
      <UButton
        icon="i-lucide-send"
        label="Send the exam"
        :loading="submitting"
        data-testid="exam-submit"
        @click="requestSubmit"
      />
      <p
        class="text-sm text-muted"
        data-testid="exam-save-state"
      >
        {{ savingCount > 0 ? "Saving…" : failedCount > 0 ? `${failedCount} not saved` : "All answers saved" }}
      </p>
    </div>

    <UModal
      v-model:open="confirmOpen"
      title="Send with unanswered questions?"
    >
      <template #body>
        <p data-testid="exam-unanswered">
          {{ unanswered }} {{ unanswered === 1 ? "question is" : "questions are" }} unanswered. Send anyway?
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
            label="Send anyway"
            data-testid="exam-submit-anyway"
            @click="submit()"
          />
        </div>
      </template>
    </UModal>
  </section>
</template>
