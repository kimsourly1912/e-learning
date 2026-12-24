<script setup lang="ts">
import type { PlayerMode, PlayerSection } from "#shared/contracts/progress";
import { formatDuration } from "#shared/courses";
import { crossesPlayerBoundary } from "#shared/utils/player-pages";
import { courseHref, examPath } from "#shared/utils/lesson-pages";
import { revealInList } from "~/features/learn/utils/reveal-in-list";

// The course outline beside a lesson, in the player and on the public lesson page (M16): ticks for done lessons and
// percent done (worked out on the server), the current lesson marked, a lock on quizzes for visitors (sign-up prompt
// 1), and the final exam for signed-in users. Each lesson links to its `href` from the server: a move from one
// lesson to another is client-side, whichever address each has (decision 0083). Rows never take a background on hover: only the current lesson looks selected.

const props = defineProps<{
  courseId: string;
  /** The course's exam switch (M21): "Final exam" when on, "Certificate" (the course page's panel) when off. */
  examEnabled: boolean;
  sections: PlayerSection[];
  currentLessonId: string;
  mode: PlayerMode;
  completedCount: number;
  lessonCount: number;
  percentDone: number;
  /** The dialog it is shown in already says "Lessons". */
  hideTitle?: boolean;
  /** Offers the button that hides the list. */
  hideable?: boolean;
}>();

const emit = defineEmits<{ hide: [] }>();

const route = useRoute();
const TYPE_ICONS = { video: "i-lucide-circle-play", document: "i-lucide-file-text", quiz: "i-lucide-list-checks" } as const;

function iconOf(lesson: PlayerSection["lessons"][number]) {
  if (lesson.completed) return "i-lucide-circle-check";
  if (props.mode === "visitor" && lesson.needsAccount) return "i-lucide-lock";
  return TYPE_ICONS[lesson.type];
}

function isFullLoad(href: string) {
  return crossesPlayerBoundary({ from: route.path, to: href });
}

// In a long course the current lesson starts out of sight: bring it into view when the list appears, and again when a
// learner's progress line arrives above it and pushes the rows down.
const list = useTemplateRef<HTMLElement>("list");
async function revealCurrent() {
  await nextTick();
  const row = list.value?.querySelector<HTMLElement>("[aria-current=page]");
  if (row) revealInList(row);
}
onMounted(revealCurrent);
watch(() => props.mode === "learner", revealCurrent);

// 44px rows below lg, where the outline is in a dialog used by touch.
const ROW = "flex items-start gap-2 border-l-2 px-3 py-2 text-sm hover:text-highlighted max-lg:min-h-11 max-lg:py-3";
</script>

<template>
  <nav
    ref="list"
    aria-label="Course outline"
    data-testid="lesson-outline"
  >
    <div
      v-if="!hideTitle"
      class="mb-3 flex items-center justify-between gap-2"
    >
      <p class="text-sm font-semibold text-highlighted">
        Lessons
      </p>
      <UButton
        v-if="hideable"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-panel-left-close"
        aria-label="Hide the lesson list"
        data-testid="hide-lessons"
        @click="emit('hide')"
      />
    </div>
    <div
      v-if="mode === 'learner'"
      class="mb-4"
      data-testid="course-percent"
    >
      <p class="text-sm tabular-nums text-muted">
        {{ completedCount }} of {{ lessonCount }} done · {{ percentDone }}%
      </p>
      <UProgress
        :model-value="percentDone"
        class="mt-2"
        color="secondary"
        size="sm"
      />
    </div>
    <section
      v-for="(section, sectionIndex) in sections"
      :key="sectionIndex"
      class="mb-4"
    >
      <h3 class="text-2xs font-medium uppercase tracking-label wrap-break-word text-muted">
        {{ section.title }}
      </h3>
      <ul class="mt-1">
        <li
          v-for="lesson in section.lessons"
          :key="lesson.id"
        >
          <NuxtLink
            :to="lesson.href"
            :external="isFullLoad(lesson.href)"
            :class="[ROW, lesson.id === currentLessonId ? 'border-secondary bg-elevated font-medium text-highlighted' : 'border-default text-muted']"
            :aria-current="lesson.id === currentLessonId ? 'page' : undefined"
            :data-testid="`outline-lesson-${lesson.id}`"
            :data-completed="lesson.completed ? 'true' : 'false'"
          >
            <UIcon
              :name="iconOf(lesson)"
              class="mt-0.5 size-4 shrink-0"
              :class="lesson.completed ? 'text-success' : ''"
              :aria-label="lesson.completed ? 'Done' : undefined"
            />
            <span class="min-w-0 flex-1 wrap-break-word">{{ lesson.title }}</span>
            <!-- On the current row's grey, muted text would fall under 4.5:1. -->
            <span
              class="mt-0.5 shrink-0 text-xs tabular-nums"
              :class="lesson.id === currentLessonId ? 'text-default' : 'text-muted'"
              data-testid="outline-time"
            >{{ formatDuration(lesson.durationSeconds) }}</span>
          </NuxtLink>
        </li>
      </ul>
    </section>
    <!-- The final exam (M10), or with the exam off (M21) the certificate: Get certificate is on the course page. The
         page says whether either is open; the server decides. -->
    <div
      v-if="mode !== 'visitor'"
      class="mt-5 border-t border-default pt-2"
    >
      <NuxtLink
        :to="examEnabled ? examPath(courseId) : courseHref(courseId)"
        :external="isFullLoad(examEnabled ? examPath(courseId) : courseHref(courseId))"
        :class="[ROW, 'border-default font-medium text-muted']"
        :data-testid="examEnabled ? 'outline-exam' : 'outline-certificate'"
      >
        <UIcon
          :name="examEnabled ? 'i-lucide-graduation-cap' : 'i-lucide-award'"
          class="mt-0.5 size-4 shrink-0"
        />
        <span class="min-w-0 flex-1">{{ examEnabled ? "Final exam" : "Certificate" }}</span>
      </NuxtLink>
    </div>
  </nav>
</template>
