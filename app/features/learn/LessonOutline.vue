<script setup lang="ts">
import type { PlayerMode, PlayerSection } from "#shared/contracts/progress";
import { formatDuration } from "#shared/courses";
import { examPath, lessonPath } from "~/features/catalog";

// The course outline beside a lesson: ticks for done lessons and percent done (worked out on the server on each
// read), the current lesson marked, a lock on documents and quizzes for visitors (sign-up prompt 1), and the final
// exam for signed-in users. Moving between lessons stays inside the player pages, so it is client-side navigation.

const props = defineProps<{
  courseSlug: string;
  sections: PlayerSection[];
  currentLessonId: string;
  mode: PlayerMode;
  completedCount: number;
  lessonCount: number;
  percentDone: number;
}>();

const TYPE_ICONS = { video: "i-lucide-circle-play", document: "i-lucide-file-text", quiz: "i-lucide-list-checks" } as const;

function iconOf(lesson: PlayerSection["lessons"][number]) {
  if (lesson.completed) return "i-lucide-circle-check";
  if (props.mode === "visitor" && lesson.needsAccount) return "i-lucide-lock";
  return TYPE_ICONS[lesson.type];
}
</script>

<template>
  <nav
    aria-label="Course outline"
    class="border border-default bg-default p-4 lg:sticky lg:top-20"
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
      <h3 class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
        {{ section.title }}
      </h3>
      <ul class="mt-1">
        <li
          v-for="lesson in section.lessons"
          :key="lesson.id"
        >
          <NuxtLink
            :to="lessonPath(courseSlug, lesson.id)"
            class="flex items-center gap-2 border-l-2 px-2 py-2 text-sm hover:bg-elevated"
            :class="lesson.id === currentLessonId ? 'border-neutral-900 bg-elevated font-medium' : 'border-transparent'"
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
    <!-- The final exam (M10). Its page says whether it is open; the server decides. -->
    <NuxtLink
      v-if="mode !== 'visitor'"
      :to="examPath(courseSlug)"
      class="mt-4 flex items-center gap-2 border-t border-default px-2 pt-4 text-sm font-medium hover:bg-elevated"
      data-testid="outline-exam"
    >
      <UIcon
        name="i-lucide-graduation-cap"
        class="size-4 shrink-0 text-muted"
      />
      <span class="min-w-0 flex-1 truncate">Final exam</span>
    </NuxtLink>
  </nav>
</template>
