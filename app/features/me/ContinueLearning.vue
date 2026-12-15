<script setup lang="ts">
import { lessonPath } from "~/features/catalog";
import type { SignedInSummary } from "./useMeSummary";

// The signed-in home's card: the course to resume and the streak (docs/design/new-look.md, section 3). Both come from
// the summary the browser asked for after the page loaded; the server worked out the numbers.

const props = defineProps<{ summary: SignedInSummary }>();

const resume = computed(() => props.summary.continueLearning);
const streak = computed(() => props.summary.points?.currentStreak ?? null);
</script>

<template>
  <section
    v-if="resume || streak !== null"
    class="border border-default bg-default p-5"
    data-testid="continue-learning"
  >
    <p v-if="resume" class="text-base font-semibold">
      Continue learning
    </p>
    <!-- The player has its own CSP, so it loads as a full page (decision 0011). -->
    <a
      v-if="resume"
      :href="lessonPath(resume.slug, resume.lessonId)"
      class="mt-3 flex items-center gap-3 border border-default p-3 hover:border-accented hover:bg-elevated"
      data-testid="continue-learning-link"
    >
      <img
        v-if="resume.coverUrl"
        :src="resume.coverUrl"
        alt=""
        class="aspect-video w-16 shrink-0 border border-default object-cover sm:w-24"
      >
      <span
        v-else
        class="flex aspect-video w-16 shrink-0 items-center justify-center border border-default bg-elevated text-muted sm:w-24"
      >
        <UIcon
          name="i-lucide-graduation-cap"
          class="size-6"
        />
      </span>
      <span class="min-w-0 flex-1">
        <span
          class="line-clamp-2 wrap-anywhere font-semibold"
          data-testid="continue-learning-title"
        >{{ resume.title }}</span>
        <UProgress
          :model-value="resume.percentDone"
          color="secondary"
          size="sm"
          class="mt-2"
          aria-label="Course progress"
        />
        <span
          class="mt-1 block text-sm tabular-nums text-muted"
          data-testid="continue-learning-percent"
        >{{ resume.percentDone }}% done</span>
      </span>
      <UIcon name="i-lucide-arrow-right" class="size-4 shrink-0" aria-hidden="true" />
    </a>
    <p
      v-if="streak !== null"
      class="flex items-center gap-1 text-sm font-medium tabular-nums text-accent"
      :class="{ 'mt-3': resume }"
      data-testid="home-streak"
    >
      <UIcon
        name="i-lucide-flame"
        class="size-4"
      />
      Streak: {{ streak }} {{ streak === 1 ? "day" : "days" }}
    </p>
  </section>
</template>
