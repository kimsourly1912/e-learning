<script setup lang="ts">
import type { ExamTryResult } from "#shared/contracts/exam";

// The latest closed try: the score and, per section, how many were right. Never the answers (agreed).

defineProps<{
  result: ExamTryResult;
  passPercent: number;
}>();
</script>

<template>
  <div
    class="space-y-3"
    data-testid="exam-result"
  >
    <UAlert
      :color="result.passed ? 'success' : 'warning'"
      variant="subtle"
      :icon="result.passed ? 'i-lucide-circle-check' : 'i-lucide-circle-x'"
      :title="result.passed ? `Passed: ${result.scorePercent}%` : `Try ${result.tryNumber} not passed: ${result.scorePercent}%`"
      :description="`${result.correctCount} of ${result.questionCount} right. You need ${passPercent}% to pass.${result.closedBy === 'deadline' ? ' Time ran out, so the answers saved in time were graded.' : ''}`"
      data-testid="exam-score"
    />
    <div
      v-if="!result.passed && result.sections.length > 0"
      class="border border-default bg-default p-5"
    >
      <h2 class="text-base font-semibold">
        By section
      </h2>
      <ul
        class="mt-2 space-y-1 text-sm"
        data-testid="exam-sections"
      >
        <li
          v-for="section in result.sections"
          :key="section.title"
          class="flex justify-between gap-4"
        >
          <span>{{ section.title }}</span>
          <span class="tabular-nums text-muted">{{ section.correct }} of {{ section.total }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>
