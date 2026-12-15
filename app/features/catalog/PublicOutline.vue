<script setup lang="ts">
import type { PublicSectionView } from "#shared/contracts/course";
import { formatDuration } from "#shared/courses";
import { lessonPath, signUpPath } from "./links";

// The course outline on the public course page. Visitors see every lesson; documents and quizzes show a lock and
// "Sign up free to open" (spec sign-up prompt 1). The lock is only a hint: the lesson pages check the account.

const props = defineProps<{
  courseSlug: string;
  sections: PublicSectionView[];
  /** null: not known yet (the page is hydrating). Both links render and the <html> class picks one (decision 0043). */
  signedIn: boolean | null;
}>();

const TYPE_ICONS = { video: "i-lucide-circle-play", document: "i-lucide-file-text", quiz: "i-lucide-list-checks" } as const;
const TYPE_LABELS = { video: "Video", document: "Reading", quiz: "Quiz" } as const;

const unknown = computed(() => props.signedIn === null);

function isLocked(needsAccount: boolean) {
  return needsAccount && props.signedIn !== true;
}

function isOpen(needsAccount: boolean) {
  return !needsAccount || props.signedIn !== false;
}
</script>

<template>
  <div
    class="space-y-6"
    data-testid="course-outline"
  >
    <section
      v-for="(section, sectionIndex) in sections"
      :key="sectionIndex"
      :data-testid="`outline-section-${sectionIndex}`"
    >
      <h3 class="text-2xs font-medium uppercase tracking-label text-muted">
        {{ section.title }}
      </h3>
      <ul class="mt-2 divide-y divide-default border border-default bg-default">
        <li
          v-for="lesson in section.lessons"
          :key="lesson.id"
          class="flex items-center gap-3 px-4 py-3"
        >
          <UIcon
            :name="TYPE_ICONS[lesson.type]"
            class="size-5 shrink-0 text-muted"
            :aria-label="TYPE_LABELS[lesson.type]"
          />
          <div class="min-w-0 flex-1">
            <p class="truncate">
              {{ lesson.title }}
            </p>
            <p class="text-xs text-dimmed">
              {{ TYPE_LABELS[lesson.type] }} · {{ formatDuration(lesson.durationSeconds) }}
            </p>
          </div>
          <!-- Sign-up shows Turnstile and needs its own CSP: a full page load, never client-side navigation. -->
          <a
            v-if="isLocked(lesson.needsAccount)"
            :class="lesson.needsAccount && unknown ? 'visitor-only' : undefined"
            :href="signUpPath(lessonPath(courseSlug, lesson.id))"
            class="flex shrink-0 items-center gap-1 text-sm text-default underline"
            data-testid="lesson-locked"
          >
            <UIcon
              name="i-lucide-lock"
              class="size-4"
            />
            Sign up free to open
          </a>
          <!-- The lesson player has its own CSP (YouTube and Vimeo): a full page load too. -->
          <a
            v-if="isOpen(lesson.needsAccount)"
            :class="lesson.needsAccount && unknown ? 'signed-in-only' : undefined"
            :href="lessonPath(courseSlug, lesson.id)"
            class="shrink-0 text-sm text-default underline"
          >
            Open
          </a>
        </li>
      </ul>
    </section>
  </div>
</template>
