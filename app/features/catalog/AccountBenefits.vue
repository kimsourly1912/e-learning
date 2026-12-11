<script setup lang="ts">
// What a free account gets on a course page (spec sign-up prompt 3).

const BENEFITS = [
  { icon: "i-lucide-award", title: "A certificate", text: "Pass the final exam and get a certificate anyone can verify." },
  { icon: "i-lucide-star", title: "Points", text: "Earn points for lessons, quizzes and finishing the course." },
  { icon: "i-lucide-medal", title: "Badges", text: "Collect badges for streaks and finished courses." },
  { icon: "i-lucide-bookmark-check", title: "Saved progress", text: "Pick up where you left off, on any device." },
] as const;
</script>

<template>
  <section
    class="rounded-lg border border-default p-5"
    data-testid="account-benefits"
  >
    <h2 class="text-lg font-semibold">
      What a free account gets you
    </h2>
    <ul class="mt-4 space-y-3">
      <li
        v-for="benefit in BENEFITS"
        :key="benefit.title"
        class="flex gap-3"
      >
        <UIcon
          :name="benefit.icon"
          class="mt-0.5 size-5 shrink-0 text-primary"
        />
        <div>
          <p class="font-medium">
            {{ benefit.title }}
          </p>
          <p class="text-sm text-muted">
            {{ benefit.text }}
          </p>
        </div>
      </li>
    </ul>
  </section>
</template>
