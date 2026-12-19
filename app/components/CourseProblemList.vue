<script setup lang="ts">
import type { CourseFileProblem } from "#shared/documents/course-file";
import { groupProblems } from "~/utils/course-file";

// The problems a course file has, as the import dialog and the public check show them: one box per file, each problem
// as its sentence (the place is in it: section and lesson by number and title) and below it the fix, then how many more
// there are past the first 50.

const props = defineProps<{ problems: readonly CourseFileProblem[]; moreProblems: number }>();
const groups = computed(() => groupProblems(props.problems));
</script>

<template>
  <div class="space-y-3">
    <section
      v-for="group in groups"
      :key="group.file"
      class="border border-default bg-default"
      data-testid="course-problem-group"
    >
      <h3 class="border-b border-default bg-muted px-3 py-2 font-mono text-sm font-semibold break-all">
        {{ group.file }}
      </h3>
      <ul class="divide-y divide-default">
        <li
          v-for="(problem, index) in group.problems"
          :key="index"
          class="space-y-1 px-3 py-2 text-sm"
          data-testid="course-problem"
        >
          <p>{{ problem.message }}</p>
          <p class="text-muted">
            {{ problem.fix }}
          </p>
        </li>
      </ul>
    </section>
    <p
      v-if="moreProblems > 0"
      class="text-sm text-muted"
      data-testid="course-problem-more"
    >
      and {{ moreProblems }} more. Fix these first, then try again.
    </p>
  </div>
</template>
