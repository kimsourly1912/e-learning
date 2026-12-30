<script setup lang="ts">
import type { StatsOverview } from "#shared/contracts/stats";
import { passRateLabel } from "~/features/stats/utils/format";

// The totals as tiles, then a card per course with learners, the most learners first (spec "See basic stats"). Courses
// nobody started are only named: a row of zeros says nothing. Counts only: the server sends no learner data.

const props = defineProps<{ stats: StatsOverview }>();

const tiles = computed(() => {
  const { learners, lessonCompletions, passedLearners, passRatePercent } = props.stats.totals;
  return [
    { label: "Learners", value: learners, testId: "stats-tile-learners" },
    { label: "Lessons finished", value: lessonCompletions, testId: "stats-tile-completions" },
    { label: "Passed the exam", value: passedLearners, testId: "stats-tile-passed" },
    { label: "Exam pass rate", value: passRateLabel(passRatePercent), testId: "stats-tile-pass-rate" },
  ];
});

const started = computed(() =>
  props.stats.courses
    .filter((course) => course.learners > 0)
    .sort((a, b) => b.learners - a.learners)
    .map((course) => ({
      course,
      numbers: [
        { label: "Learners", value: course.learners },
        { label: "Lessons finished", value: course.lessonCompletions },
        { label: "Passed the exam", value: course.passedLearners },
      ],
    })),
);
const notStarted = computed(() => props.stats.courses.filter((course) => course.learners === 0));
</script>

<template>
  <div
    v-if="stats.courses.length === 0"
    class="flex flex-col items-center gap-2 border border-dashed border-default bg-default px-6 py-10 text-center"
    data-testid="stats-empty"
  >
    <p class="font-medium">
      No courses yet.
    </p>
    <p class="max-w-sm text-sm text-muted">
      Numbers appear when you create a course and learners start it.
    </p>
    <UButton
      class="mt-2"
      color="neutral"
      variant="outline"
      label="Go to your courses"
      to="/author"
    />
  </div>
  <div
    v-else
    class="space-y-6"
  >
    <div>
      <dl
        class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
        data-testid="stats-totals"
      >
        <div
          v-for="tile in tiles"
          :key="tile.label"
          class="border border-default bg-default p-4"
        >
          <dt class="text-sm text-muted">
            {{ tile.label }}
          </dt>
          <dd
            class="mt-1 text-2xl font-semibold tabular-nums"
            :data-testid="tile.testId"
          >
            {{ tile.value }}
          </dd>
        </div>
      </dl>
      <p
        v-if="started.length > 1"
        class="mt-2 text-xs text-muted"
        data-testid="stats-totals-note"
      >
        A learner in several courses counts once here.
      </p>
    </div>

    <section
      v-if="started.length > 0"
      aria-labelledby="stats-courses-heading"
    >
      <h2
        id="stats-courses-heading"
        class="mb-3 text-base font-semibold"
      >
        By course
      </h2>
      <ul class="grid gap-4 md:grid-cols-2">
        <li
          v-for="{ course, numbers } in started"
          :key="course.courseId"
          class="flex flex-col border border-default bg-default p-4"
          data-testid="stats-row"
        >
          <div class="flex items-start justify-between gap-3">
            <h3 class="min-w-0 font-semibold wrap-anywhere">
              <NuxtLink
                :to="`/author/courses/${course.courseId}`"
                class="hover:underline"
              >
                {{ course.title }}
              </NuxtLink>
            </h3>
            <CourseStatusBadge
              class="shrink-0"
              :status="course.status"
            />
          </div>
          <dl class="mt-4 mb-4 grid grid-cols-3 gap-3">
            <!-- The number is first to the eye, its name first to a screen reader. -->
            <div
              v-for="number in numbers"
              :key="number.label"
              class="flex flex-col-reverse justify-end"
            >
              <dt class="text-xs text-muted">
                {{ number.label }}
              </dt>
              <dd
                class="text-xl font-semibold tabular-nums"
                data-testid="stats-value"
              >
                {{ number.value }}
              </dd>
            </div>
          </dl>
          <div class="mt-auto border-t border-default pt-3 text-sm">
            <p
              v-if="course.passRatePercent === null"
              class="text-muted"
              data-testid="stats-tries"
            >
              No finished exam tries yet
            </p>
            <template v-else>
              <p class="flex items-baseline justify-between gap-3">
                <span class="text-muted">Exam pass rate</span>
                <span data-testid="stats-tries">
                  <span class="font-semibold tabular-nums">{{ passRateLabel(course.passRatePercent) }}</span>
                  <span class="text-muted tabular-nums"> · {{ course.passedTries }} of {{ course.closedTries }} {{ course.closedTries === 1 ? "try" : "tries" }}</span>
                </span>
              </p>
              <UProgress
                class="mt-2"
                :model-value="course.passRatePercent"
                color="neutral"
                size="sm"
                :aria-label="`Exam pass rate of ${course.title}`"
              />
            </template>
          </div>
        </li>
      </ul>
    </section>

    <section
      v-if="notStarted.length > 0"
      aria-labelledby="stats-not-started-heading"
    >
      <h2
        id="stats-not-started-heading"
        class="mb-3 text-base font-semibold"
      >
        No learners yet
      </h2>
      <ul class="divide-y divide-default border border-default bg-default">
        <li
          v-for="course in notStarted"
          :key="course.courseId"
          class="flex items-center justify-between gap-3 px-4 py-3 text-sm"
          data-testid="stats-not-started"
        >
          <NuxtLink
            :to="`/author/courses/${course.courseId}`"
            class="min-w-0 font-medium wrap-anywhere hover:underline"
          >
            {{ course.title }}
          </NuxtLink>
          <CourseStatusBadge
            class="shrink-0"
            :status="course.status"
          />
        </li>
      </ul>
    </section>
  </div>
</template>
