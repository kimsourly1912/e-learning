<script setup lang="ts">
import type { AdminCourseListView } from "#shared/contracts/admin";
import { adminErrorMessage } from "~/features/admin/utils/messages";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The courses on one account's page: the first page of the Courses list, filtered to this owner. A failure here leaves
// the rest of the account's page working.

const props = defineProps<{ userId: string }>();
const rpc = useRpc();

const data = ref<AdminCourseListView | null>(null);
const problem = ref<string | null>(null);

async function load() {
  problem.value = null;
  try {
    data.value = await rpc.admin.course.list({ page: 1, search: "", ownerId: props.userId });
  } catch (error) {
    problem.value = adminErrorMessage(rpcErrorCode(error));
  }
}

onMounted(load);
</script>

<template>
  <section
    class="border border-default bg-default p-5"
    aria-labelledby="courses-heading"
    data-testid="account-courses"
  >
    <h2
      id="courses-heading"
      class="text-base font-semibold"
    >
      Courses
    </h2>
    <p class="mt-1 text-xs text-muted">
      Drafts don't show here, so the list can be shorter than the count.
    </p>
    <UAlert
      v-if="problem"
      class="mt-3"
      color="error"
      variant="subtle"
      :title="problem"
      role="alert"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-else-if="!data"
      class="mt-3"
      label="Loading courses"
    >
      <SkeletonRows
        :rows="2"
        badge
      />
    </LoadingSkeleton>
    <p
      v-else-if="data.courses.length === 0"
      class="mt-2 text-sm text-muted"
    >
      None to show.
    </p>
    <ul
      v-else
      class="mt-2 divide-y divide-default"
    >
      <li
        v-for="course in data.courses"
        :key="course.id"
        class="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
        data-testid="account-course"
      >
        <NuxtLink
          :to="{ path: '/admin/courses', query: { courseId: course.id } }"
          class="min-w-0 font-medium break-words hover:underline"
        >
          {{ course.title }}
        </NuxtLink>
        <span class="flex flex-wrap items-center gap-2">
          <CourseStatusBadge :status="course.status" />
          <UBadge
            v-if="course.takenDown"
            color="error"
            variant="subtle"
            :label="`Taken down ${formatDay(course.takenDown.at)}`"
          />
          <span class="text-xs text-muted tabular-nums">{{ course.learners }} {{ course.learners === 1 ? "learner" : "learners" }}</span>
        </span>
      </li>
    </ul>
    <NuxtLink
      v-if="data && data.courses.length > 0"
      :to="{ path: '/admin/courses', query: { ownerId: props.userId } }"
      class="mt-2 inline-block text-sm font-medium underline"
      data-testid="their-courses"
    >
      See all in Courses
    </NuxtLink>
  </section>
</template>
