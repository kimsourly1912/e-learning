<script setup lang="ts">
import type { StatsOverview } from "#shared/contracts/stats";
import { passRateLabel } from "./format";

// One row per course and a totals row (spec "See basic stats"). Counts only: the server sends no learner data.

const props = defineProps<{ stats: StatsOverview }>();

const tiles = computed(() => [
  { label: "Learners", value: props.stats.totals.learners, testId: "stats-tile-learners" },
  { label: "Lesson completions", value: props.stats.totals.lessonCompletions, testId: "stats-tile-completions" },
  { label: "Pass rate", value: passRateLabel(props.stats.totals.passRatePercent), testId: "stats-tile-pass-rate" },
]);
</script>

<template>
  <p
    v-if="stats.courses.length === 0"
    class="border border-default bg-default p-4 text-muted"
    data-testid="stats-empty"
  >
    No courses yet. Numbers appear when you create a course and learners start it.
  </p>
  <div v-else>
    <!-- The same totals as the last table row, as three tiles. -->
    <dl
      class="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3"
      data-testid="stats-tiles"
    >
      <div
        v-for="tile in tiles"
        :key="tile.label"
        class="border border-default bg-default p-4"
      >
        <dt class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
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
    <div class="overflow-x-auto border border-default bg-default">
    <table
      class="w-full text-left text-sm"
      data-testid="stats-table"
    >
      <thead class="border-b border-default bg-muted text-[11px] font-medium uppercase tracking-[.08em] text-muted">
        <tr>
          <th
            scope="col"
            class="px-4 py-3 font-medium"
          >
            Course
          </th>
          <th
            scope="col"
            class="px-3 py-3 text-right font-medium"
          >
            Learners
          </th>
          <th
            scope="col"
            class="px-3 py-3 text-right font-medium"
          >
            Lesson completions
          </th>
          <th
            scope="col"
            class="px-3 py-3 text-right font-medium"
          >
            Pass rate
          </th>
          <th
            scope="col"
            class="px-3 py-3 text-right font-medium"
          >
            Passed / closed tries
          </th>
          <th
            scope="col"
            class="px-4 py-3 text-right font-medium"
          >
            Learners who passed
          </th>
        </tr>
      </thead>
      <tbody class="divide-y divide-default">
        <tr
          v-for="course in stats.courses"
          :key="course.courseId"
          data-testid="stats-row"
        >
          <th
            scope="row"
            class="px-4 py-3 font-medium"
          >
            {{ course.title }}
            <CourseStatusBadge
              class="ml-2"
              :status="course.status"
            />
          </th>
          <td class="px-3 py-3 text-right tabular-nums">
            {{ course.learners }}
          </td>
          <td class="px-3 py-3 text-right tabular-nums">
            {{ course.lessonCompletions }}
          </td>
          <td class="px-3 py-3 text-right tabular-nums">
            {{ passRateLabel(course.passRatePercent) }}
          </td>
          <td class="px-3 py-3 text-right tabular-nums">
            {{ course.passedTries }} / {{ course.closedTries }}
          </td>
          <td class="px-4 py-3 text-right tabular-nums">
            {{ course.passedLearners }}
          </td>
        </tr>
      </tbody>
      <tfoot class="border-t-2 border-default bg-muted font-semibold">
        <tr data-testid="stats-totals">
          <th
            scope="row"
            class="px-4 py-3"
          >
            All courses
          </th>
          <td class="px-3 py-3 text-right tabular-nums">
            {{ stats.totals.learners }}
          </td>
          <td class="px-3 py-3 text-right tabular-nums">
            {{ stats.totals.lessonCompletions }}
          </td>
          <td class="px-3 py-3 text-right tabular-nums">
            {{ passRateLabel(stats.totals.passRatePercent) }}
          </td>
          <td class="px-3 py-3 text-right tabular-nums">
            {{ stats.totals.passedTries }} / {{ stats.totals.closedTries }}
          </td>
          <td class="px-4 py-3 text-right tabular-nums">
            {{ stats.totals.passedLearners }}
          </td>
        </tr>
      </tfoot>
    </table>
    <p
      class="border-t border-default px-4 py-3 text-xs text-muted"
      data-testid="stats-totals-note"
    >
      In "All courses", a learner in several courses counts once, so the learner totals can be lower than the sum of the
      rows.
    </p>
    </div>
  </div>
</template>
