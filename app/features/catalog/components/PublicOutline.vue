<script setup lang="ts">
import type { PublicSectionView } from "#shared/contracts/course";
import { formatDuration } from "#shared/courses";
import { signUpPath } from "~/features/catalog/utils/links";

// The course outline on the public course page. Visitors see every lesson; only quizzes show a lock, "Sign up free to
// take this quiz." (spec sign-up prompt 1, reworded M16). The lock is only a hint: the lesson pages check the account.
// Each lesson is a plain link to its `href` from the server, so search engines find the document lessons' public
// pages, and a move to the player (its own CSP) is a full page load.

const props = defineProps<{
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
            :href="signUpPath(lesson.href)"
            class="flex shrink-0 items-center gap-1 text-sm text-default underline"
            data-testid="lesson-locked"
          >
            <UIcon
              name="i-lucide-lock"
              class="size-4"
            />
            Sign up free to take this quiz.
          </a>
          <!-- A plain link: the player has its own CSP (YouTube and Vimeo), and search engines follow it to a document. -->
          <a
            v-if="isOpen(lesson.needsAccount)"
            :class="lesson.needsAccount && unknown ? 'signed-in-only' : undefined"
            :href="lesson.href"
            :data-testid="`outline-open-${lesson.id}`"
            class="shrink-0 text-sm text-default underline"
          >
            Open
          </a>
        </li>
      </ul>
    </section>
  </div>
</template>
