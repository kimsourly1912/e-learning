<script setup lang="ts">
import type { PublicSectionView } from "#shared/contracts/course";
import { formatDuration } from "#shared/courses";
import { signUpPath } from "~/features/catalog/utils/links";

// The course outline on the public course page. Visitors see every lesson; only quizzes show a lock, "Sign up free to
// take this quiz." (spec sign-up prompt 1, reworded M16). The lock is only a hint: the lesson pages check the account.
// Each lesson is a plain link to its `href` from the server, so search engines find the readings, and a move onto a
// lesson page (its own CSP) is a full page load. A learner's done lessons get the player outline's tick in place of the
// type icon, at the same size, so nothing moves when they arrive after the page is running.

const props = defineProps<{
  sections: PublicSectionView[];
  /** null: not known yet (the page is hydrating). Both links render and the <html> class picks one (decision 0043). */
  signedIn: boolean | null;
  /** The learner's done lessons, from the signed-in summary; empty for everyone else and until it answers. */
  completedLessonIds?: string[];
}>();

const TYPE_ICONS = { video: "i-lucide-circle-play", document: "i-lucide-file-text", quiz: "i-lucide-list-checks" } as const;
const TYPE_LABELS = { video: "Video", document: "Reading", quiz: "Quiz" } as const;

const unknown = computed(() => props.signedIn === null);
const done = computed(() => new Set(props.completedLessonIds));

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
      <h3 class="text-2xs font-medium uppercase tracking-label text-muted break-words">
        {{ section.title }}
      </h3>
      <ul class="mt-2 divide-y divide-default border border-default bg-default">
        <!-- The shown link's after: box covers the row, so the whole row opens the lesson. -->
        <li
          v-for="lesson in section.lessons"
          :key="lesson.id"
          class="relative flex items-center gap-3 px-4 py-3 hover:bg-muted"
          :data-completed="done.has(lesson.id) ? 'true' : 'false'"
        >
          <!-- A done lesson's tick has no name of its own: the row's link says "Done", once. -->
          <UIcon
            :name="done.has(lesson.id) ? 'i-lucide-circle-check' : TYPE_ICONS[lesson.type]"
            class="size-5 shrink-0"
            :class="done.has(lesson.id) ? 'text-success' : 'text-muted'"
            :aria-label="done.has(lesson.id) ? undefined : TYPE_LABELS[lesson.type]"
          />
          <!-- On a narrow screen the sign-up link goes under the title. -->
          <div class="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
            <div class="min-w-0 self-stretch sm:flex-1">
              <p class="break-words">
                {{ lesson.title }}
              </p>
              <p class="text-xs text-muted">
                {{ TYPE_LABELS[lesson.type] }} · {{ formatDuration(lesson.durationSeconds) }}
              </p>
            </div>
            <!-- Sign-up shows Turnstile and needs its own CSP: a full page load, never client-side navigation. -->
            <a
              v-if="isLocked(lesson.needsAccount)"
              :class="lesson.needsAccount && unknown ? 'visitor-only' : undefined"
              :href="signUpPath(lesson.href)"
              :aria-label="`Sign up free to take this quiz. ${lesson.title}`"
              class="flex shrink-0 items-center gap-1 text-sm text-default underline after:absolute after:inset-0"
              data-testid="lesson-locked"
            >
              <UIcon
                name="i-lucide-lock"
                class="size-4"
              />
              Sign up free to take this quiz.
            </a>
          </div>
          <!-- A plain link: the player has its own CSP (YouTube and Vimeo), and search engines follow it to a document. -->
          <a
            v-if="isOpen(lesson.needsAccount)"
            :class="lesson.needsAccount && unknown ? 'signed-in-only' : undefined"
            :href="lesson.href"
            :aria-label="done.has(lesson.id) ? `Open: ${lesson.title}. Done` : `Open: ${lesson.title}`"
            :data-testid="`outline-open-${lesson.id}`"
            class="shrink-0 text-sm text-default underline after:absolute after:inset-0"
          >
            Open
          </a>
        </li>
      </ul>
    </section>
  </div>
</template>
