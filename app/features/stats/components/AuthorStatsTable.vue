<script setup lang="ts">
import type { StatsOverview } from "#shared/contracts/stats";
import { passRateLabel } from "~/features/stats/utils/format";

// One row per course and a totals row (spec "See basic stats"). Counts only: the server sends no learner data.
// Below sm the table turns into one card per row: the header hides (screen readers keep it) and each cell shows its
// own label above the number, two cells per line.

const props = defineProps<{ stats: StatsOverview }>();

type Counts = StatsOverview["totals"];

const columns = ["Learners", "Lesson completions", "Pass rate", "Passed / closed tries", "Learners who passed"];

function cellsFor(counts: Counts) {
  return [
    counts.learners,
    counts.lessonCompletions,
    passRateLabel(counts.passRatePercent),
    `${counts.passedTries} / ${counts.closedTries}`,
    counts.passedLearners,
  ].map((value, index) => ({ label: columns[index]!, value }));
}

const tiles = computed(() => [
  { label: "Learners", value: props.stats.totals.learners, testId: "stats-tile-learners" },
  { label: "Lesson completions", value: props.stats.totals.lessonCompletions, testId: "stats-tile-completions" },
  { label: "Pass rate", value: passRateLabel(props.stats.totals.passRatePercent), testId: "stats-tile-pass-rate" },
]);

const rows = computed(() => props.stats.courses.map((course) => ({ course, cells: cellsFor(course) })));
const totalCells = computed(() => cellsFor(props.stats.totals));

// Shared classes: a table cell from sm up, a labelled block in the card below it.
const rowClass = "max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:gap-y-3 max-sm:p-4";
const headCellClass = "px-4 py-3 max-sm:col-span-2 max-sm:p-0";
const cellClass = "px-3 py-3 text-right tabular-nums last:px-4 max-sm:p-0 max-sm:text-left max-sm:last:p-0";
const cellLabelClass = "block text-2xs font-medium uppercase tracking-label text-muted sm:hidden";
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
        <dt class="text-2xs font-medium uppercase tracking-label text-muted">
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
        class="w-full text-left text-sm max-sm:block"
        data-testid="stats-table"
      >
        <thead class="border-b border-default bg-muted text-2xs font-medium uppercase tracking-label text-muted max-sm:sr-only">
          <tr>
            <th
              scope="col"
              class="px-4 py-3 font-medium"
            >
              Course
            </th>
            <th
              v-for="(column, index) in columns"
              :key="column"
              scope="col"
              class="py-3 text-right font-medium"
              :class="index === columns.length - 1 ? 'px-4' : 'px-3'"
            >
              {{ column }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-default max-sm:block">
          <tr
            v-for="row in rows"
            :key="row.course.courseId"
            :class="rowClass"
            data-testid="stats-row"
          >
            <th
              scope="row"
              class="font-medium"
              :class="headCellClass"
            >
              <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{{ row.course.title }}</span>
                <CourseStatusBadge :status="row.course.status" />
              </span>
            </th>
            <td
              v-for="cell in row.cells"
              :key="cell.label"
              :class="cellClass"
            >
              <span :class="cellLabelClass">{{ cell.label }}</span>
              <span data-testid="stats-value">{{ cell.value }}</span>
            </td>
          </tr>
        </tbody>
        <tfoot class="border-t-2 border-default bg-muted font-semibold max-sm:block">
          <tr
            :class="rowClass"
            data-testid="stats-totals"
          >
            <th
              scope="row"
              :class="headCellClass"
            >
              All courses
            </th>
            <td
              v-for="cell in totalCells"
              :key="cell.label"
              :class="cellClass"
            >
              <span :class="cellLabelClass">{{ cell.label }}</span>
              <span data-testid="stats-value">{{ cell.value }}</span>
            </td>
          </tr>
        </tfoot>
      </table>
      <p
        class="border-t border-default px-4 py-3 text-xs text-muted"
        data-testid="stats-totals-note"
      >
        In "All courses", a learner in several courses counts once, so the learner totals can be lower than the sum of
        the rows.
      </p>
    </div>
  </div>
</template>
