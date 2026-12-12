<script setup lang="ts">
import type { StatsOverview } from "#shared/contracts/stats";
import { passRateLabel } from "./format";

// One row per course and a totals row (spec "See basic stats"). Counts only: the server sends no learner data.

defineProps<{ stats: StatsOverview }>();

const STATUS_COLORS = { draft: "neutral", published: "success", unpublished: "warning" } as const;
</script>

<template>
  <p
    v-if="stats.courses.length === 0"
    class="text-muted"
    data-testid="stats-empty"
  >
    No courses yet. Numbers appear when you create a course and learners start it.
  </p>
  <div
    v-else
    class="overflow-x-auto"
  >
    <table
      class="w-full text-left text-sm"
      data-testid="stats-table"
    >
      <thead class="border-b border-default text-muted">
        <tr>
          <th
            scope="col"
            class="py-2 pr-4 font-medium"
          >
            Course
          </th>
          <th
            scope="col"
            class="px-2 py-2 text-right font-medium"
          >
            Learners
          </th>
          <th
            scope="col"
            class="px-2 py-2 text-right font-medium"
          >
            Lesson completions
          </th>
          <th
            scope="col"
            class="px-2 py-2 text-right font-medium"
          >
            Pass rate
          </th>
          <th
            scope="col"
            class="px-2 py-2 text-right font-medium"
          >
            Passed / closed tries
          </th>
          <th
            scope="col"
            class="py-2 pl-2 text-right font-medium"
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
            class="py-2 pr-4 font-medium"
          >
            {{ course.title }}
            <UBadge
              class="ml-2"
              size="sm"
              variant="subtle"
              :color="STATUS_COLORS[course.status]"
              :label="course.status"
            />
          </th>
          <td class="px-2 py-2 text-right tabular-nums">
            {{ course.learners }}
          </td>
          <td class="px-2 py-2 text-right tabular-nums">
            {{ course.lessonCompletions }}
          </td>
          <td class="px-2 py-2 text-right tabular-nums">
            {{ passRateLabel(course.passRatePercent) }}
          </td>
          <td class="px-2 py-2 text-right tabular-nums">
            {{ course.passedTries }} / {{ course.closedTries }}
          </td>
          <td class="py-2 pl-2 text-right tabular-nums">
            {{ course.passedLearners }}
          </td>
        </tr>
      </tbody>
      <tfoot class="border-t-2 border-default font-semibold">
        <tr data-testid="stats-totals">
          <th
            scope="row"
            class="py-2 pr-4"
          >
            All courses
          </th>
          <td class="px-2 py-2 text-right tabular-nums">
            {{ stats.totals.learners }}
          </td>
          <td class="px-2 py-2 text-right tabular-nums">
            {{ stats.totals.lessonCompletions }}
          </td>
          <td class="px-2 py-2 text-right tabular-nums">
            {{ passRateLabel(stats.totals.passRatePercent) }}
          </td>
          <td class="px-2 py-2 text-right tabular-nums">
            {{ stats.totals.passedTries }} / {{ stats.totals.closedTries }}
          </td>
          <td class="py-2 pl-2 text-right tabular-nums">
            {{ stats.totals.passedLearners }}
          </td>
        </tr>
      </tfoot>
    </table>
    <p
      class="mt-2 text-xs text-muted"
      data-testid="stats-totals-note"
    >
      In "All courses", a learner in several courses counts once, so the learner totals can be lower than the sum of the
      rows.
    </p>
  </div>
</template>
