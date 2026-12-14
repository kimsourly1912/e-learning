<script setup lang="ts">
import type { MyLearningCourse } from "#shared/contracts/progress";
import { useSignedIn } from "~/features/auth";
import { lessonPath, signInPath } from "~/features/catalog";
import { MyCertificates } from "~/features/certificates";
import { carryOverWatchedVideos } from "~/features/learn";
import { MyPoints } from "~/features/leaderboard";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// My learning (plan M8): the learner's courses in progress, most recent first, and finished ones (final exam
// passed, from M10) and certificates (M11). Percent done is worked out on the server on each read. Links into a lesson are full page loads:
// the player pages have their own CSP (YouTube and Vimeo).

definePageMeta({ layout: "learn" });
useSeoMeta({ title: "My learning · E-learning", robots: "noindex" });

const rpc = useRpc();
const signedIn = useSignedIn();

const { data, error, refresh } = await useAsyncData("my-learning", async () => {
  try {
    const [learning, certificates] = await Promise.all([rpc.learn.myLearning(), rpc.certificate.listMine()]);
    return { ...learning, certificates: certificates.certificates };
  } catch (caught) {
    if (rpcErrorCode(caught) === "UNAUTHENTICATED") return null;
    throw caught;
  }
});

if (data.value === null) await navigateTo(signInPath("/my-learning"));
signedIn.value = Boolean(data.value);

onMounted(async () => {
  if (data.value && (await carryOverWatchedVideos()) > 0) await refresh();
});

function continuePath(course: MyLearningCourse) {
  return course.continueLessonId ? lessonPath(course.slug, course.continueLessonId) : `/courses/${course.slug}`;
}
</script>

<template>
  <UContainer>
    <h1 class="text-3xl font-semibold tracking-tight">
      My learning
    </h1>
    <UAlert
      v-if="error"
      class="mt-6"
      color="error"
      variant="subtle"
      title="Your courses didn't load. Reload the page to try again."
    />
    <template v-else-if="data">
      <!-- Null for the author's account, which never earns points. -->
      <section
        v-if="data.points"
        class="mt-6"
      >
        <h2 class="text-base font-semibold">
          Points and badges
        </h2>
        <MyPoints :points="data.points" />
      </section>

      <section :class="data.points ? 'mt-8' : 'mt-6'">
        <h2 class="text-base font-semibold">
          In progress
        </h2>
        <p
          v-if="data.inProgress.length === 0"
          class="mt-3 text-muted"
        >
          You haven't started a course yet.
          <NuxtLink
            to="/courses"
            class="font-medium text-default underline underline-offset-2"
          >Find one in the catalog</NuxtLink>.
        </p>
        <ul
          v-else
          class="mt-3 grid gap-4 sm:grid-cols-2"
          data-testid="courses-in-progress"
        >
          <li
            v-for="course in data.inProgress"
            :key="course.slug"
            class="flex flex-col border border-default bg-default p-5"
            :data-testid="`my-course-${course.slug}`"
          >
            <p class="text-base font-semibold">
              {{ course.title }}
            </p>
            <p
              v-if="course.unpublished"
              class="mt-1 text-xs text-muted"
            >
              No longer in the catalog. You can still finish it.
            </p>
            <p class="mt-2 text-sm tabular-nums text-muted">
              <template v-if="course.lessonCount === 0">
                No lessons yet
              </template>
              <template v-else-if="course.percentDone === 100">
                All lessons done. The final exam comes next.
              </template>
              <template v-else>
                {{ course.completedCount }} of {{ course.lessonCount }} lessons done · {{ course.percentDone }}%
              </template>
            </p>
            <UProgress
              :model-value="course.percentDone"
              class="mt-2"
              size="sm"
              color="secondary"
            />
            <!-- The player pages have their own CSP: a plain link, a full page load. -->
            <UButton
              v-if="course.continueLessonId"
              :href="continuePath(course)"
              external
              class="mt-4 self-start"
              size="sm"
              icon="i-lucide-book-open"
              label="Continue"
              data-testid="continue"
            />
          </li>
        </ul>
      </section>

      <section class="mt-8">
        <h2 class="text-base font-semibold">
          Finished
        </h2>
        <p
          v-if="data.finished.length === 0"
          class="mt-3 text-muted"
        >
          Courses you finish (final exam passed) show here.
        </p>
        <ul
          v-else
          class="mt-3 grid gap-4 sm:grid-cols-2"
        >
          <li
            v-for="course in data.finished"
            :key="course.slug"
            class="flex flex-col border border-default bg-default p-5"
          >
            <p class="text-base font-semibold">
              {{ course.title }}
            </p>
            <UButton
              v-if="course.continueLessonId"
              :href="continuePath(course)"
              external
              class="mt-4 self-start"
              size="sm"
              color="neutral"
              variant="outline"
              label="Review"
            />
          </li>
        </ul>
      </section>

      <section class="mt-8">
        <h2 class="text-base font-semibold">
          Certificates
        </h2>
        <MyCertificates :certificates="data.certificates" />
      </section>
    </template>
  </UContainer>
</template>
