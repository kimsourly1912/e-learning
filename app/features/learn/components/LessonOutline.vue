<script setup lang="ts">
import type { PlayerMode, PlayerSection } from "#shared/contracts/progress";
import { formatDuration } from "#shared/courses";
import { crossesPlayerBoundary } from "#shared/utils/player-pages";
import { courseHref, examPath } from "#shared/utils/lesson-pages";

// The course outline beside a lesson, in the player and on a public document page (M16): ticks for done lessons and
// percent done (worked out on the server), the current lesson marked, a lock on quizzes for visitors (sign-up prompt
// 1), and the final exam for signed-in users. Each lesson links to its `href` from the server: a move between two
// player pages is client-side, a move between the player and a public document page (an ad page with its own CSP)
// is a full page load.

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
}>();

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
</script>

<template>
  <nav
    aria-label="Course outline"
    class="border border-default bg-default p-4 lg:sticky lg:top-20 lg:max-h-lesson-outline lg:overflow-y-auto"
    data-testid="lesson-outline"
  >
    <div
      v-if="mode === 'learner'"
      class="mb-4 border-b border-default pb-4"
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
      <h3 class="text-2xs font-medium uppercase tracking-label text-muted">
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
            class="flex items-center gap-2 border-l-2 px-2 py-2 text-sm hover:bg-elevated"
            :class="lesson.id === currentLessonId ? 'border-inverted bg-elevated font-medium' : 'border-transparent'"
            :aria-current="lesson.id === currentLessonId ? 'page' : undefined"
            :data-testid="`outline-lesson-${lesson.id}`"
            :data-completed="lesson.completed ? 'true' : 'false'"
          >
            <UIcon
              :name="iconOf(lesson)"
              class="size-4 shrink-0"
              :class="lesson.completed ? 'text-success' : 'text-muted'"
              :aria-label="lesson.completed ? 'Done' : undefined"
            />
            <span class="min-w-0 flex-1 truncate">{{ lesson.title }}</span>
            <span class="shrink-0 text-xs tabular-nums text-dimmed">{{ formatDuration(lesson.durationSeconds) }}</span>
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
        class="flex items-center gap-2 px-2 py-2 text-sm font-medium hover:bg-elevated"
        :data-testid="examEnabled ? 'outline-exam' : 'outline-certificate'"
      >
        <UIcon
          :name="examEnabled ? 'i-lucide-graduation-cap' : 'i-lucide-award'"
          class="size-4 shrink-0 text-muted"
        />
        <span class="min-w-0 flex-1 truncate">{{ examEnabled ? "Final exam" : "Certificate" }}</span>
      </NuxtLink>
    </div>
  </nav>
</template>
