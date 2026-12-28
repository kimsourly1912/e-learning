<script setup lang="ts">
import type { PlayerMode, PlayerSection } from "#shared/contracts/progress";
import { parsePublicLessonPath } from "#shared/utils/lesson-pages";
import { useAccountView, useSignedIn, useSignedInCheck } from "~/features/auth";
import { LessonDocument, lessonHeadings } from "~/features/documents";
import { useMeSummary } from "~/features/me";
import { ReportCourse } from "~/features/reports";
import LessonFrame from "./LessonFrame.vue";
import LessonStateFailed from "./LessonStateFailed.vue";
import PdfDownloadButton from "./PdfDownloadButton.vue";
import PublicLessonEnd from "./PublicLessonEnd.vue";
import SignUpPrompt from "./SignUpPrompt.vue";
import VideoBox from "./VideoBox.vue";
import { QuizLesson, VideoLesson } from "~/features/learn/utils/lesson-parts";
import { usePublicLessonState } from "~/features/learn/composables/usePublicLessonState";
import { closePrompt, isPromptClosed, readWatchedVideos } from "~/features/learn/utils/visitor-memory";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The public page of every lesson of a published course (decision 0083; M16 for readings): server-rendered from
// lesson.getPublic, the same HTML for everyone (decision 0023), no ads. The server draws what a visitor sees: a
// reading's text (indexable), an empty box for a video, and a quiz's sign-up prompt (both noindex). After it loads, a
// signed-in user's state (done, position, PDF, the outline's ticks) comes from learn.lessonState. A video's player is
// added once it is known who watches, and a quiz's questions are asked for only by a signed-in user. Missing lessons,
// lessons of another course or of courses that aren't published, and malformed ids are a 404.

const route = useRoute();
const { me, pending: summaryPending } = useMeSummary();
// A failed summary leaves the button: the server decides who may report.
const offersReport = computed(() => !summaryPending.value && !me.value?.isAdmin);
const siteUrl = useRuntimeConfig().public.siteUrl;
const rpc = useRpc();
const toast = useToast();
const nuxtApp = useNuxtApp();
// The ids from the address (decision 0054): well-formed UUIDs, lower-cased; anything else is a 404.
const address = computed(() => parsePublicLessonPath(route.path));
const courseId = computed(() => address.value?.courseId ?? "");
const lessonId = computed(() => address.value?.lessonId ?? "");

const NOT_FOUND_CODES = ["COURSE_NOT_FOUND", "LESSON_NOT_FOUND", "VALIDATION_FAILED"];

const { data: page, error } = await useAsyncData(
  () => `lesson-page:${courseId.value}:${lessonId.value}`,
  async () => {
    if (!address.value) return null;
    try {
      return await rpc.lesson.getPublic(address.value);
    } catch (caught) {
      // A move in the browser to a course that stopped being published: load the address as a new document, so the
      // server can send it to the player. The new document renders on the server, so this can't repeat.
      if (rpcErrorCode(caught) === "COURSE_NOT_FOUND" && import.meta.client && !nuxtApp.isHydrating) {
        reloadNuxtApp({ path: route.fullPath });
        return new Promise<null>(() => {});
      }
      if (NOT_FOUND_CODES.includes(rpcErrorCode(caught))) return null;
      throw caught;
    }
  },
);
if (error.value) throw createError({ statusCode: 500, statusMessage: "Something went wrong", fatal: import.meta.client });
if (!page.value) throw createError({ statusCode: 404, statusMessage: "Lesson not found", fatal: import.meta.client });

const { state, status, reload } = usePublicLessonState({
  courseId: () => courseId.value,
  lessonId: () => lessonId.value,
  onCarriedOver: (count) => toast.add({ title: "Progress saved", description: `${count} ${count === 1 ? "video" : "videos"} you watched before signing in now count as done.` }),
});

const type = computed(() => page.value?.lesson.type ?? "document");

interface Watching {
  mode: PlayerMode;
  positionSeconds: number;
  completed: boolean;
}

// Who the video or the quiz is shown to, set once per lesson: the player or the quiz then stays, whatever the state
// does next, and the start position never changes. A visitor is one only when the server said so, never on the
// browser's hint or a check that got no answer: a learner's video must not start as a visitor's, which saves nothing.
const signedIn = useSignedIn();
const check = useSignedInCheck();
const watching = shallowRef<Watching | null>(null);
onMounted(() => {
  watch([state, check, signedIn], () => {
    if (watching.value || type.value === "document") return;
    if (state.value) {
      const { mode, positionSeconds, completed } = state.value;
      watching.value = { mode, positionSeconds, completed };
    } else if (type.value === "video" && check.value === "answered" && !signedIn.value) {
      watching.value = { mode: "visitor", positionSeconds: 0, completed: false };
    }
  }, { immediate: true });
});

const videoLesson = computed(() => {
  const lesson = page.value?.lesson;
  if (!lesson || !watching.value) return null;
  const { positionSeconds, completed } = watching.value;
  return { id: lesson.id, video: lesson.video, durationSeconds: lesson.durationSeconds, positionSeconds, completed };
});
const videoDone = computed(() => state.value?.completed ?? watching.value?.completed ?? false);

const { showMember, showVisitor, memberClass, visitorClass } = useAccountView();
// Only quizzes need an account (M16, spec sign-up prompt 1).
const QUIZ_PROMPT = "Sign up free to take this quiz.";

// A video's visitor prompts: one at a time, inside the page, and once closed it stays closed on this page for this visit.
const videoEnded = ref(false);
const watchedTick = ref(0);
const promptClosed = ref(false);
onMounted(() => {
  promptClosed.value = isPromptClosed(route.path);
});

const courseVideoIds = computed(() =>
  (page.value?.sections ?? []).flatMap((section) => section.lessons.filter((lesson) => lesson.type === "video").map((lesson) => lesson.id)),
);

const watchedCount = computed(() => {
  void watchedTick.value;
  if (watching.value?.mode !== "visitor") return 0;
  const watched = readWatchedVideos();
  return courseVideoIds.value.filter((id) => watched[id]).length;
});

const prompt = computed(() => {
  if (watching.value?.mode !== "visitor" || promptClosed.value) return null;
  if (videoEnded.value) return "Sign up free to save your progress and take the quiz.";
  if (watchedCount.value > 0) {
    const total = courseVideoIds.value.length;
    return `You watched ${watchedCount.value} of ${total} ${total === 1 ? "video" : "videos"}. Sign up free to save your progress.`;
  }
  return null;
});

function closeThisPrompt() {
  closePrompt(route.path);
  promptClosed.value = true;
}

// The outline in the player's shape, with this user's ticks once their state has loaded.
const sections = computed<PlayerSection[]>(() => {
  const done = new Set(state.value?.completedLessonIds ?? []);
  return (page.value?.sections ?? []).map((section) => ({
    title: section.title,
    lessons: section.lessons.map((lesson) => ({
      id: lesson.id,
      type: lesson.type,
      title: lesson.title,
      durationSeconds: lesson.durationSeconds,
      needsAccount: lesson.needsAccount,
      completed: done.has(lesson.id),
      href: lesson.href,
    })),
  }));
});

const headings = computed(() => (page.value?.lesson.document ? lessonHeadings(page.value.lesson.document) : []));

// Previous and Next by their address, for the type and length the outline has.
const listed = computed(() => sections.value.flatMap((section) => section.lessons));
const previous = computed(() => listed.value.find((lesson) => lesson.href === page.value?.previous?.href) ?? null);
const next = computed(() => listed.value.find((lesson) => lesson.href === page.value?.next?.href) ?? null);

const outline = computed(() => ({
  examEnabled: page.value?.course.examEnabled ?? false,
  sections: sections.value,
  mode: state.value?.mode ?? "visitor" as const,
  completedCount: state.value?.completedCount ?? 0,
  lessonCount: state.value?.lessonCount ?? page.value?.lessonCount ?? 0,
  percentDone: state.value?.percentDone ?? 0,
}));

const pageUrl = computed(() => `${siteUrl}${page.value?.canonicalPath ?? route.path}`);
const coverUrl = computed(() => (page.value?.course.coverUrl ? `${siteUrl}${page.value.course.coverUrl}` : undefined));
useSeoMeta({
  title: () => (page.value ? `${page.value.lesson.title} · ${page.value.course.title}` : "Lesson"),
  description: () => page.value?.lesson.description || undefined,
  ogTitle: () => page.value?.lesson.title ?? "Lesson",
  ogDescription: () => page.value?.lesson.description || undefined,
  ogType: "article",
  ogUrl: () => pageUrl.value,
  // Videos and quizzes stay out of search (decision 0083). In the server's HTML, and gone on a move to a reading.
  robots: () => (type.value === "document" ? undefined : "noindex"),
  ogImage: () => coverUrl.value,
  twitterCard: () => (coverUrl.value ? "summary_large_image" : "summary"),
});
useHead({ link: [{ rel: "canonical", href: () => pageUrl.value }] });
</script>

<template>
  <LessonFrame
    v-if="page"
    :course-id="page.course.id"
    :course-title="page.course.title"
    :lesson="{ id: page.lesson.id, type: page.lesson.type, title: page.lesson.title, durationSeconds: page.lesson.durationSeconds }"
    :headings="headings"
    :outline="outline"
    :previous="previous"
    :next="next"
  >
    <template #notices>
      <UAlert
        v-if="state?.mode === 'preview'"
        color="warning"
        variant="subtle"
        icon="i-lucide-eye"
        title="Preview: nothing is saved, no points earned."
        :ui="{ root: 'items-center px-3 py-1.5', icon: 'size-4' }"
        data-testid="preview-banner"
      />
    </template>

    <article
      v-if="page.lesson.type === 'document'"
      data-testid="document-lesson"
    >
      <PdfDownloadButton
        v-if="page.lesson.hasPdf && state?.pdfAllowed"
        class="mb-4"
        :course-id="page.course.id"
        :lesson-id="page.lesson.id"
      />
      <LessonDocument
        v-if="page.lesson.document"
        :tree="page.lesson.document"
      />
      <PublicLessonEnd
        :lesson-id="page.lesson.id"
        :return-to="page.canonicalPath"
        :state="state"
        :status="status"
        @completed="reload"
        @retry="reload"
      />
    </article>

    <div
      v-else-if="page.lesson.type === 'video'"
      class="space-y-4"
    >
      <template v-if="videoLesson && watching">
        <VideoLesson
          :lesson="videoLesson"
          :course-id="page.course.id"
          :mode="watching.mode"
          @completed="reload"
          @ended="videoEnded = true"
          @watched="watchedTick += 1"
        />
        <p
          v-if="watching.mode !== 'preview' && !videoDone"
          class="text-sm text-muted"
          data-testid="video-90-note"
        >
          Counts as watched at 90%.
        </p>
        <p
          v-if="videoDone"
          class="flex items-center gap-2 border border-default bg-default px-4 py-3 text-sm text-success"
          data-testid="video-done"
        >
          <UIcon
            name="i-lucide-circle-check"
            class="size-4"
          />
          Done
        </p>
        <SignUpPrompt
          v-if="prompt"
          :message="prompt"
          :return-to="page.canonicalPath"
          closable
          @close="closeThisPrompt"
        />
      </template>
      <LessonStateFailed
        v-else-if="status === 'failed'"
        @retry="reload"
      />
      <VideoBox v-else />
    </div>

    <template v-else>
      <QuizLesson
        v-if="watching"
        :lesson-id="page.lesson.id"
        :completed="state?.completed ?? watching.completed"
        :preview="watching.mode === 'preview'"
        @completed="reload"
      />
      <!-- Only ever for a signed-in user, or when the account check got no answer. -->
      <LessonStateFailed
        v-else-if="status === 'failed'"
        @retry="reload"
      />
      <!-- Until the account check is done both views are in the HTML and the <html> class picks one (decision 0043).
           With no answer from it, neither: the lesson's state says who is here. -->
      <template v-else>
        <SignUpPrompt
          v-if="showVisitor && check !== 'failed'"
          :class="visitorClass"
          :message="QUIZ_PROMPT"
          :return-to="page.canonicalPath"
        />
        <div
          v-if="showMember || check === 'failed'"
          :class="check === 'failed' ? undefined : memberClass"
        >
          <LoadingSkeleton label="Loading the quiz">
            <USkeleton class="h-32 w-full motion-reduce:animate-none" />
          </LoadingSkeleton>
        </div>
      </template>
    </template>

    <!-- "learner" is a signed-in user who doesn't own the course: the owner gets "preview". Not for an admin, known
         only once the signed-in summary (the header asks it) has answered. -->
    <template #footer>
      <ReportCourse
        v-if="state?.mode === 'learner' && page.lesson.type !== 'document' && offersReport"
        class="mt-4"
        :course-id="page.course.id"
      />
    </template>
  </LessonFrame>
</template>
