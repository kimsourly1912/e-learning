<script setup lang="ts">
import type { MyCertificate } from "#shared/contracts/certificate";
import { courseHref } from "#shared/utils/lesson-pages";
import type { MyLearningCourse, MyLearningView } from "#shared/contracts/progress";
import { setSignedIn } from "~/features/auth";
import { signInPath } from "~/features/catalog";
import { MyCertificates } from "~/features/certificates";
import { carryOverWatchedVideos } from "~/features/learn";
import { MyPoints } from "~/features/leaderboard";
import { LearningEmptyState, LearningStateIcon } from "~/features/me";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// My learning (plan M8): the learner's courses in progress, most recent first, and finished ones (final exam
// passed, from M10) and certificates (M11). Percent done is worked out on the server on each read. Links into a lesson are full page loads:
// the player pages have their own CSP (YouTube and Vimeo).

definePageMeta({ layout: "learn", middleware: "signed-in" });
useSeoMeta({ title: "My learning · E-learning", robots: "noindex" });

const rpc = useRpc();
const router = useRouter();
const nuxt = useNuxtApp();

// Scope the cached response to this visit so returning to the page always checks the current session.
const { data, status, refresh } = useAsyncData(`my-learning:${useId()}`, async (_nuxt, { signal }) => {
  const [learning, certificates] = await Promise.allSettled([
    rpc.learn.myLearning(undefined, { signal }),
    rpc.certificate.listMine(undefined, { signal }),
  ]);
  if ([learning, certificates].some((result) => result.status === "rejected" && rpcErrorCode(result.reason) === "UNAUTHENTICATED")) {
    return { signedOut: true as const };
  }
  return {
    signedOut: false as const,
    learning: learning.status === "fulfilled" ? learning.value : null,
    certificates: certificates.status === "fulfilled" ? certificates.value.certificates : null,
  };
}, { lazy: true });

const learning = shallowRef<MyLearningView>();
const certificates = shallowRef<MyCertificate[]>();
const loading = computed(() => status.value === "idle" || status.value === "pending");
const noLearningHistory = computed(() => learning.value
  && !learning.value.inProgress.length && !learning.value.finished.length
  && certificates.value?.length === 0);
const loadProblem = computed(() => {
  const result = data.value;
  if (!result || result.signedOut) return null;
  if (!result.learning && !result.certificates) {
    return {
      title: "Couldn’t load your learning",
      description: learning.value || certificates.value ? "Showing your last loaded information." : "Try again to load your courses and certificates.",
    };
  }
  if (!result.learning) {
    return {
      title: "Couldn’t load your courses",
      description: learning.value ? "Showing your last loaded courses." : undefined,
    };
  }
  if (!result.certificates) {
    return {
      title: "Couldn’t load your certificates",
      description: certificates.value ? "Showing your last loaded certificates." : undefined,
    };
  }
  return null;
});

let carriedOver = false;
let active = true;
onScopeDispose(() => {
  active = false;
});

watch(data, async (result) => {
  if (!result) return;
  if (result.signedOut) {
    learning.value = undefined;
    certificates.value = undefined;
    nuxt.runWithContext(() => setSignedIn(false));
    await router.replace(signInPath("/my-learning"));
    return;
  }
  if (result.learning) learning.value = result.learning;
  if (result.certificates) certificates.value = result.certificates;
  if (result.learning || result.certificates) nuxt.runWithContext(() => setSignedIn(true));
  if (result.learning && !carriedOver) {
    carriedOver = true;
    const imported = await carryOverWatchedVideos();
    if (imported > 0 && active && !data.value?.signedOut) await refresh();
  }
}, { immediate: true });

function continuePath(course: MyLearningCourse) {
  return course.continueHref ?? courseHref(course.id);
}
</script>

<template>
  <UContainer>
    <h1 class="text-3xl font-semibold tracking-tight">
      My learning
    </h1>
    <UAlert
      v-if="loadProblem"
      class="mt-6"
      color="error"
      variant="subtle"
      :title="loadProblem.title"
      :description="loadProblem.description"
      role="alert"
    >
      <template #leading>
        <LearningStateIcon kind="error" />
      </template>
      <template #actions>
        <UButton
          type="button"
          label="Try again"
          color="neutral"
          variant="outline"
          :loading="loading"
          @click="refresh()"
        />
      </template>
    </UAlert>

    <LoadingSkeleton
      v-if="loading && !learning && !certificates && !loadProblem"
      label="Loading your learning"
      class="mt-6"
      data-testid="my-learning-loading"
    >
      <USkeleton class="h-5 w-40 motion-reduce:animate-none" />
      <SkeletonTiles class="mt-3 grid-cols-2 sm:grid-cols-4" />
      <USkeleton class="mt-8 h-5 w-28 motion-reduce:animate-none" />
      <div class="mt-3 grid gap-4 sm:grid-cols-2">
        <div
          v-for="card in 2"
          :key="card"
          class="flex flex-col border border-default bg-default p-5"
        >
          <USkeleton class="h-5 w-3/4 motion-reduce:animate-none" />
          <USkeleton class="mt-3 h-3 w-1/2 motion-reduce:animate-none" />
          <USkeleton class="mt-2 h-1.5 w-full motion-reduce:animate-none" />
          <USkeleton class="mt-4 h-8 w-28 motion-reduce:animate-none" />
        </div>
      </div>
    </LoadingSkeleton>

    <LearningEmptyState
      v-if="noLearningHistory"
      class="mt-6"
      kind="courses"
      title="Start your first course"
      description="Open a lesson and the course will appear in My learning."
      prominent
      data-testid="my-learning-empty"
    >
      <template #actions>
        <UButton to="/courses" label="Browse courses" />
      </template>
    </LearningEmptyState>
    <template v-if="learning">
      <!-- Null for the author's account, which never earns points. -->
      <section
        v-if="learning.points"
        class="mt-6"
      >
        <h2 class="text-base font-semibold">
          Points and badges
        </h2>
        <MyPoints :points="learning.points" />
      </section>

      <section v-if="!noLearningHistory" :class="learning.points ? 'mt-8' : 'mt-6'">
        <h2 class="text-base font-semibold">
          In progress
        </h2>
        <LearningEmptyState
          v-if="learning.inProgress.length === 0"
          class="mt-3"
          kind="courses"
          title="No courses in progress"
          description="Open a lesson to start a course."
        >
          <template #actions>
            <UButton to="/courses" label="Browse courses" color="neutral" variant="outline" />
          </template>
        </LearningEmptyState>
        <ul
          v-else
          class="mt-3 grid gap-4 sm:grid-cols-2"
          data-testid="courses-in-progress"
        >
          <li
            v-for="course in learning.inProgress"
            :key="course.id"
            class="flex flex-col border border-default bg-default p-5"
            :data-testid="`my-course-${course.id}`"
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
              :aria-label="`Lesson progress for ${course.title}`"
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

      <section v-if="!noLearningHistory" class="mt-8">
        <h2 class="text-base font-semibold">
          Finished
        </h2>
        <LearningEmptyState
          v-if="learning.finished.length === 0"
          class="mt-3"
          kind="finished"
          title="No finished courses yet"
          description="Pass the final exam to finish a course."
        />
        <ul
          v-else
          class="mt-3 grid gap-4 sm:grid-cols-2"
        >
          <li
            v-for="course in learning.finished"
            :key="course.id"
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

    </template>
    <section v-if="certificates && !noLearningHistory" class="mt-8">
      <h2 class="text-base font-semibold">
        Certificates
      </h2>
      <MyCertificates v-if="certificates.length" :certificates="certificates" />
      <LearningEmptyState
        v-else
        class="mt-3"
        kind="certificates"
        title="No certificates yet"
        description="Pass a course’s final exam to earn a certificate."
      />
    </section>
  </UContainer>
</template>
