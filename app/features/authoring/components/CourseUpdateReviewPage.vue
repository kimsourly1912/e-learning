<script setup lang="ts">
import type { CourseUpdateReview } from "#shared/contracts/course-update";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import {
  REVIEW_FILE_HINT,
  reviewFieldLabels,
  reviewGroups,
  reviewIsEmpty,
  reviewWarningMessage,
} from "~/features/authoring/utils/course-update";
import { publishProblemMessage, TAKEN_DOWN_PUBLISH } from "~/features/authoring/utils/messages";
import { useAuthorLeaveGuard } from "~/utils/author-leave";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Review of a course's private update (M23, decision 0059): what publishing would change, compared with the live
// course now, what still blocks it and what it means for learners in progress. Publish update sends the version this
// review describes: if the update (or the live course) changed since, the server answers 409 and the review is loaded
// again, so nothing is published that the author did not see.

const route = useRoute();
const courseId = String(route.params.id);
const { report, messageFor } = useAuthorErrors();
const leaveGuard = useAuthorLeaveGuard();
const toast = useToast();

const review = ref<CourseUpdateReview | null>(null);
const title = ref("");
/** The admin took the course down (M28): the update can't be published until it is restored. */
const takenDown = ref(false);
const blocked = ref<string | null>(null);
/** The update is gone: it was published or discarded (here, in another tab, or by a double press). */
const gone = ref(false);
const publishing = ref(false);
/** Why the last publish did not happen, shown above the lists. */
const notice = ref<{ kind: "stale" | "not-ready"; text: string } | null>(null);

const groups = computed(() => (review.value ? reviewGroups(review.value) : []));
const empty = computed(() => !!review.value && reviewIsEmpty(review.value));
/** The server refuses a publish with problems (COURSE_NOT_READY); the button stays off until the review lists none. */
const hasProblems = computed(() => (review.value?.problems.length ?? 0) > 0);

async function loadReview() {
  try {
    review.value = await useRpc().courseUpdate.review({ courseId });
    gone.value = false;
  } catch (error) {
    if (rpcErrorCode(error) === "UPDATE_NOT_FOUND") {
      review.value = null;
      gone.value = true;
    } else {
      throw error;
    }
  }
}

async function load() {
  try {
    const [course] = await Promise.all([useRpc().course.get({ id: courseId }), loadReview()]);
    title.value = course.title;
    takenDown.value = !!course.takenDown;
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN" || code === "COURSE_NOT_FOUND") blocked.value = messageFor(error);
    else await report(error);
  }
}

async function publish() {
  if (!review.value || publishing.value || hasProblems.value || takenDown.value) return;
  publishing.value = true;
  notice.value = null;
  try {
    await useRpc().courseUpdate.publish({ courseId, expectedVersion: review.value.version });
    toast.add({ title: "Update published" });
    const leave = async () => navigateTo(`/author/courses/${courseId}`);
    await (leaveGuard ? leaveGuard.withoutPrompt(leave) : leave());
  } catch (error) {
    const code = await report(error);
    try {
      if (code === "VERSION_CONFLICT") {
        // Something changed after this review was made (another tab, or an API key's replace): show the new one.
        await loadReview();
        notice.value = { kind: "stale", text: "The update changed after you opened this page. The review below is the latest one. Check it, then publish again." };
      } else if (code === "COURSE_NOT_READY") {
        await loadReview();
        notice.value = { kind: "not-ready", text: "Not published. The update isn't ready yet. Fix what is listed under \"Needs fixing\", then publish again." };
      } else if (code === "COURSE_TAKEN_DOWN") {
        takenDown.value = true;
      } else if (code === "UPDATE_NOT_FOUND") {
        gone.value = true;
        review.value = null;
      }
    } catch (reloadError) {
      await report(reloadError);
    }
  } finally {
    publishing.value = false;
  }
}

onMounted(load);
</script>

<template>
  <UContainer class="max-w-4xl">
    <UAlert
      v-if="blocked"
      color="warning"
      variant="subtle"
      :title="blocked"
    />
    <template v-else>
      <AuthorPageHeader
        title="Review update"
        :description="title ? `${title}. Learners keep seeing the published version until you publish.` : undefined"
        :back="{ to: `/author/courses/${courseId}`, label: 'Back to the course' }"
      >
        <template
          v-if="review"
          #actions
        >
          <UButton
            icon="i-lucide-upload"
            label="Publish update"
            :loading="publishing"
            :disabled="hasProblems || takenDown"
            data-testid="publish-update"
            @click="publish"
          />
        </template>
      </AuthorPageHeader>

      <UAlert
        v-if="gone"
        color="neutral"
        variant="subtle"
        icon="i-lucide-circle-check"
        title="This update was already published or discarded."
        orientation="horizontal"
        data-testid="review-gone"
      >
        <template #actions>
          <UButton
            :to="`/author/courses/${courseId}`"
            color="neutral"
            variant="outline"
            label="Back to the course"
          />
        </template>
      </UAlert>

      <LoadingSkeleton
        v-else-if="!review"
        label="Loading the review"
        class="space-y-4"
        data-testid="review-loading"
      >
        <SkeletonPanel
          :fields="0"
          description
        />
        <SkeletonPanel
          :fields="0"
          description
        />
      </LoadingSkeleton>

      <div
        v-else
        class="space-y-4"
        data-testid="review-page"
      >
        <p
          v-if="takenDown"
          class="text-sm text-error"
          role="status"
          data-testid="publish-update-taken-down"
        >
          {{ TAKEN_DOWN_PUBLISH }}
        </p>

        <p
          v-if="hasProblems"
          class="text-sm text-warning"
          role="status"
          data-testid="publish-update-reason"
        >
          Publish update is off until the problems under "Needs fixing" are fixed.
        </p>

        <UAlert
          v-if="notice"
          :color="notice.kind === 'stale' ? 'warning' : 'error'"
          variant="subtle"
          :title="notice.text"
          role="alert"
          :data-testid="notice.kind === 'stale' ? 'review-stale' : 'review-not-ready'"
        />

        <section
          v-if="review.problems.length > 0"
          class="border border-warning bg-default p-5"
          data-testid="review-problems"
        >
          <h2 class="text-base font-semibold">
            Needs fixing
          </h2>
          <p class="mt-1 text-sm text-muted">
            The update can't be published until these are fixed. Go back to the course to edit it.
          </p>
          <ul class="mt-3 list-disc space-y-1 pl-5 text-sm">
            <li
              v-for="problem in review.problems"
              :key="problem"
            >
              {{ publishProblemMessage(problem) }}
            </li>
          </ul>
        </section>

        <UAlert
          v-for="warning in review.warnings"
          :key="warning.code"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="reviewWarningMessage(warning)"
          data-testid="review-warning"
        />

        <p
          v-if="empty"
          class="border border-dashed border-default bg-default p-6 text-center text-sm text-muted"
          data-testid="review-empty"
        >
          Nothing differs from the published course yet.
        </p>

        <section
          v-if="review.courseFields.length > 0"
          class="border border-default bg-default p-5"
          data-testid="review-course-fields"
        >
          <h2 class="text-base font-semibold">
            Course details
          </h2>
          <ul class="mt-3 list-disc space-y-1 pl-5 text-sm">
            <li
              v-for="field in reviewFieldLabels(review.courseFields)"
              :key="field"
            >
              {{ field }}
            </li>
          </ul>
        </section>

        <section
          v-for="group in groups"
          v-show="group.added.length + group.changed.length + group.removed.length > 0"
          :key="group.key"
          class="border border-default bg-default p-5"
          :data-testid="`review-${group.key}`"
        >
          <h2 class="text-base font-semibold">
            {{ group.title }}
          </h2>
          <div class="mt-3 space-y-4 text-sm">
            <div v-if="group.added.length > 0">
              <p class="text-2xs font-medium uppercase tracking-label text-muted">
                Added ({{ group.added.length }})
              </p>
              <ul class="mt-1 list-disc space-y-1 pl-5">
                <li
                  v-for="line in group.added"
                  :key="line"
                  class="break-words"
                >
                  {{ line }}
                </li>
              </ul>
            </div>
            <div v-if="group.changed.length > 0">
              <p class="text-2xs font-medium uppercase tracking-label text-muted">
                Changed ({{ group.changed.length }})
              </p>
              <ul class="mt-1 list-disc space-y-1 pl-5">
                <li
                  v-for="entry in group.changed"
                  :key="entry.label"
                  class="break-words"
                >
                  {{ entry.label }}
                  <span class="text-muted">: {{ entry.fields.join(", ") }}</span>
                </li>
              </ul>
            </div>
            <div v-if="group.removed.length > 0">
              <p class="text-2xs font-medium uppercase tracking-label text-muted">
                Removed ({{ group.removed.length }})
              </p>
              <ul class="mt-1 list-disc space-y-1 pl-5">
                <li
                  v-for="line in group.removed"
                  :key="line"
                  class="break-words"
                >
                  {{ line }}
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section
          class="border border-default bg-default p-5"
          data-testid="review-exam-pool"
        >
          <h2 class="text-base font-semibold">
            Final exam pool
          </h2>
          <p class="mt-1 text-sm tabular-nums">
            {{ review.examPool.before }} → {{ review.examPool.after }} questions
          </p>
        </section>

        <p
          class="text-sm text-muted"
          data-testid="review-file-hint"
        >
          {{ REVIEW_FILE_HINT }}
        </p>
      </div>
    </template>
  </UContainer>
</template>
