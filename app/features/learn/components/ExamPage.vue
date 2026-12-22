<script setup lang="ts">
import type { ExamView } from "#shared/contracts/exam";
import { parseExamPath } from "#shared/utils/lesson-pages";
import { useSignedIn } from "~/features/auth";
import { signInPath } from "~/features/catalog";
import { CertificateDownloadButton, verifyPath } from "~/features/certificates";
import { CertificateNameForm, ExamTry, ExamTryResult } from "~/features/learn";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The final exam page (plan M10): SPA, no ads, signed in only. The server decides everything from the session: if
// the exam is open, the questions (fixed and shuffled at the start), the deadline, the grade and the certificate.
// This page shows the state the server sends and reads the exam again whenever the server says a try changed.

definePageMeta({ layout: "learn", middleware: "signed-in" });
useSeoMeta({ robots: "noindex" });

const route = useRoute();
const rpc = useRpc();
const toast = useToast();
const signedIn = useSignedIn();
// The course id from the address (decision 0054): a well-formed UUID, lower-cased; anything else is a 404.
const courseId = computed(() => parseExamPath(route.path)?.courseId ?? null);

const view = ref<ExamView | null>(null);
const loadFailed = ref(false);
const starting = ref(false);
const editingName = ref(false);
/** The learner has a certificate, so the server won't change their name (decision 0029). */
const nameLocked = ref(false);

const NOT_FOUND_CODES = ["COURSE_NOT_FOUND", "VALIDATION_FAILED"];

async function load() {
  loadFailed.value = false;
  if (!courseId.value) {
    showError({ statusCode: 404, statusMessage: "Course not found" });
    return;
  }
  try {
    view.value = await rpc.exam.get({ courseId: courseId.value });
    signedIn.value = true;
    await loadNameLock();
  } catch (caught) {
    const code = rpcErrorCode(caught);
    if (code === "UNAUTHENTICATED") {
      await navigateTo(signInPath(route.fullPath));
      return;
    }
    if (NOT_FOUND_CODES.includes(code)) {
      showError({ statusCode: 404, statusMessage: "Course not found" });
      return;
    }
    loadFailed.value = true;
  }
}

/** Whether the name is locked, to hide the edit. Only a hint: the server refuses the edit either way. */
async function loadNameLock() {
  if (view.value?.status !== "ready" || view.value.certificateName === null) return;
  try {
    nameLocked.value = (await rpc.certificate.listMine()).certificates.length > 0;
  } catch {
    nameLocked.value = false;
  }
}

onMounted(load);

useHead({ title: () => (view.value ? `Final exam · ${view.value.course.title}` : "Final exam") });

const START_MESSAGES: Record<string, string> = {
  EXAM_LOCKED: "Finish every lesson first.",
  CERTIFICATE_NAME_REQUIRED: "Type your full name for the certificate first.",
  EXAM_WAIT: "You used 3 tries. The next one opens 24 hours after the last.",
  EXAM_ALREADY_PASSED: "You already passed this exam.",
  EXAM_NOT_READY: "This exam isn't ready yet. Please try again later.",
};

async function start() {
  starting.value = true;
  try {
    view.value = await rpc.exam.start({ courseId: courseId.value ?? "" });
    window.scrollTo({ top: 0 });
  } catch (caught) {
    const code = rpcErrorCode(caught);
    toast.add({ color: "warning", title: "Couldn't start the exam", description: START_MESSAGES[code] ?? `Please try again (${code}).` });
    await load();
  } finally {
    starting.value = false;
  }
}

function onNameSaved(name: string) {
  if (view.value) view.value = { ...view.value, certificateName: name };
  editingName.value = false;
}

function onFinished(next: ExamView) {
  view.value = next;
}

async function onClosed() {
  toast.add({ color: "warning", title: "This try is closed", description: "Time ran out. Here is the result of the answers saved in time." });
  await load();
}

function formatDateTime(at: number) {
  return new Date(at).toLocaleString();
}

function formatDate(at: number) {
  return new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

const minutes = computed(() => (view.value ? Math.ceil(view.value.timeLimitSeconds / 60) : 0));
const needsName = computed(() => view.value?.status === "ready" && (view.value.certificateName === null || editingName.value));
</script>

<template>
  <UContainer class="max-w-3xl">
    <UAlert
      v-if="loadFailed"
      color="error"
      variant="subtle"
      title="Couldn't load the exam."
      :actions="[{ label: 'Try again', onClick: load }]"
    />
    <LoadingSkeleton
      v-else-if="!view"
      label="Loading the exam"
      data-testid="exam-loading"
    >
      <USkeleton class="h-3 w-40 motion-reduce:animate-none" />
      <USkeleton class="mt-2 h-8 w-48 motion-reduce:animate-none" />
      <div class="mt-4 space-y-4 border border-default bg-default p-6">
        <USkeleton class="h-5 w-1/2 motion-reduce:animate-none" />
        <USkeleton class="h-3 w-full motion-reduce:animate-none" />
        <USkeleton class="h-3 w-2/3 motion-reduce:animate-none" />
        <USkeleton class="h-9 w-32 motion-reduce:animate-none" />
      </div>
    </LoadingSkeleton>

    <template v-else>
      <p class="text-2xs font-medium uppercase tracking-label text-muted">
        {{ view.course.title }}
      </p>
      <h1 class="mt-1 text-2xl font-semibold tracking-tight">
        Final exam
      </h1>

      <div
        class="mt-4 space-y-4"
        :data-status="view.status"
        data-testid="exam-page"
      >
        <ExamTry
          v-if="view.status === 'open' && view.openTry"
          :key="view.openTry.id"
          :course-id="view.course.id"
          :open-try="view.openTry"
          :server-now="view.serverNow"
          @finished="onFinished"
          @closed="onClosed"
        />

        <template v-else>
          <UAlert
            v-if="view.status === 'preview'"
            color="warning"
            variant="subtle"
            icon="i-lucide-eye"
            title="Preview as a learner"
            :description="`Learners get ${view.questionsPerTry} questions drawn from the exam pool, ${minutes} minutes, and need ${view.passPercent}% to pass. You can't take the exam of your own course.`"
            data-testid="exam-preview"
          />

          <UAlert
            v-else-if="view.status === 'locked'"
            color="neutral"
            variant="subtle"
            icon="i-lucide-lock"
            :title="view.lessonsLeft > 0 ? `Finish ${view.lessonsLeft} more ${view.lessonsLeft === 1 ? 'lesson' : 'lessons'} to open the exam.` : 'This course has no lessons yet.'"
            data-testid="exam-locked"
          />

          <!-- Passed: the certificate, or what it still waits for. -->
          <template v-else-if="view.status === 'passed'">
            <div
              v-if="view.certificate"
              class="border border-default bg-default p-6"
              data-testid="exam-certificate"
            >
              <div class="flex items-center gap-3">
                <UIcon
                  name="i-lucide-award"
                  class="size-8 text-primary"
                />
                <div>
                  <p class="font-semibold">
                    You earned the certificate
                  </p>
                  <p class="text-sm text-muted">
                    {{ view.certificate.fullName }} · {{ formatDate(view.certificate.issuedAt) }}
                  </p>
                </div>
              </div>
              <p class="mt-3 text-sm text-muted">
                Certificate ID: <span class="font-mono">{{ view.certificate.id }}</span>
              </p>
              <div class="mt-4 flex flex-wrap items-center gap-3">
                <CertificateDownloadButton :certificate-id="view.certificate.id" />
                <NuxtLink
                  :to="verifyPath(view.certificate.id)"
                  class="text-sm text-primary hover:underline"
                  data-testid="certificate-verify-link"
                >
                  Verify link
                </NuxtLink>
              </div>
            </div>
            <UAlert
              v-else-if="view.certificatePending === 'verify_email'"
              color="warning"
              variant="subtle"
              icon="i-lucide-mail"
              title="You passed. Verify your email to get the certificate."
              description="Open the link we sent you (or send a new one from Settings), then come back to this page."
              data-testid="exam-pending"
            />
            <UAlert
              v-else-if="view.certificatePending === 'finish_lessons'"
              color="warning"
              variant="subtle"
              icon="i-lucide-book-open"
              :title="`You passed. Finish the ${view.lessonsLeft} new ${view.lessonsLeft === 1 ? 'lesson' : 'lessons'} to get the certificate.`"
              description="The course got new lessons. Your pass is kept."
              data-testid="exam-pending"
            />
          </template>

          <ExamTryResult
            v-if="view.lastTry"
            :result="view.lastTry"
            :pass-percent="view.passPercent"
          />

          <UAlert
            v-if="view.status === 'waiting' && view.retryAt"
            color="neutral"
            variant="subtle"
            icon="i-lucide-clock"
            title="You used 3 tries."
            :description="`Take a break and review the lessons. Your next try opens on ${formatDateTime(view.retryAt)}.`"
            data-testid="exam-waiting"
          />

          <template v-if="view.status === 'ready'">
            <div class="border border-default bg-default p-5 text-sm">
              <ul class="list-disc space-y-1 pl-5">
                <li>{{ view.questionsPerTry }} questions, {{ minutes }} minutes. The timer keeps running if you leave.</li>
                <li>You need {{ view.passPercent }}% to pass. Your answers are saved as you go.</li>
                <li>
                  {{ view.triesLeftBeforeWait }} {{ view.triesLeftBeforeWait === 1 ? "try" : "tries" }} left before a 24-hour break.
                </li>
              </ul>
            </div>

            <CertificateNameForm
              v-if="needsName"
              :current="view.certificateName"
              @saved="onNameSaved"
              @cancel="editingName = false"
              @locked="nameLocked = true; editingName = false"
            />
            <template v-else>
              <p
                class="text-sm"
                data-testid="exam-certificate-name"
              >
                Name on the certificate: <span class="font-medium">{{ view.certificateName }}</span>
                <UButton
                  v-if="!nameLocked"
                  class="ml-2"
                  size="xs"
                  color="neutral"
                  variant="link"
                  label="Change"
                  @click="editingName = true"
                />
              </p>
              <p
                v-if="nameLocked"
                class="text-sm text-muted"
                data-testid="exam-name-locked"
              >
                Your name is locked because you already have a certificate. Ask the course's author to fix a typo.
              </p>
              <UButton
                icon="i-lucide-play"
                :label="view.triesUsed === 0 ? 'Start the exam' : 'Start a new try'"
                :loading="starting"
                data-testid="exam-start"
                @click="start"
              />
            </template>
          </template>
        </template>
      </div>
    </template>
  </UContainer>
</template>
