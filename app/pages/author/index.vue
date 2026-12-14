<script setup lang="ts">
import * as v from "valibot";
import type { CourseSummaryView } from "#shared/contracts/course";
import { courseTitleSchema, slugFromTitle, slugSchema } from "#shared/courses";
import { CategoryManager, useAuthorErrors } from "~/features/authoring";
import { FixCertificateName } from "~/features/certificates";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The author area's home: every course (drafts too), a new-course form and the categories.
// The server allows only the author; this page only explains its answer.

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Author · E-learning", robots: "noindex" });

const { report, messageFor } = useAuthorErrors();
const courses = ref<CourseSummaryView[]>([]);
const loading = ref(true);
const blocked = ref<string | null>(null);
const title = ref("");
const slug = ref("");
const slugEdited = ref(false);
const creating = ref(false);

function firstIssue(schema: v.GenericSchema, value: string) {
  if (value === "") return null;
  const result = v.safeParse(schema, value);
  return result.success ? null : (result.issues[0]?.message ?? null);
}
const titleError = computed(() => firstIssue(courseTitleSchema, title.value));
const slugError = computed(() => firstIssue(slugSchema, slug.value));

watch(title, (value) => {
  if (!slugEdited.value) slug.value = slugFromTitle(value);
});

async function load() {
  loading.value = true;
  try {
    courses.value = await useRpc().course.list();
  } catch (error) {
    if (rpcErrorCode(error) === "FORBIDDEN") blocked.value = messageFor(error);
    else await report(error);
  } finally {
    loading.value = false;
  }
}

async function createCourse() {
  if (!title.value || titleError.value || slugError.value) return;
  creating.value = true;
  try {
    const course = await useRpc().course.create({ title: title.value.trim(), slug: slug.value.trim() });
    await navigateTo(`/author/courses/${course.id}`);
  } catch (error) {
    await report(error);
  } finally {
    creating.value = false;
  }
}

onMounted(load);
</script>

<template>
  <UContainer class="max-w-4xl">
    <h1 class="text-3xl font-semibold tracking-tight">
      Author area
    </h1>

    <p
      v-if="loading"
      class="mt-6 text-muted"
    >
      Loading…
    </p>

    <UAlert
      v-else-if="blocked"
      class="mt-6"
      color="warning"
      variant="subtle"
      :title="blocked"
    />

    <template v-else>
      <section class="mt-6">
        <h2 class="text-base font-semibold">
          Courses
        </h2>
        <ul class="mt-3 divide-y divide-default border border-default bg-default">
          <li
            v-if="courses.length === 0"
            class="p-4 text-sm text-muted"
          >
            No courses yet.
          </li>
          <li
            v-for="course in courses"
            :key="course.id"
            class="flex items-center gap-3 p-4"
          >
            <NuxtLink
              :to="`/author/courses/${course.id}`"
              class="font-medium hover:underline"
            >
              {{ course.title }}
            </NuxtLink>
            <span class="text-sm text-muted">/{{ course.slug }}</span>
            <CourseStatusBadge
              class="ms-auto"
              :status="course.status"
            />
          </li>
        </ul>

        <form
          class="mt-4 flex flex-wrap items-start gap-2 border border-default bg-default p-5"
          @submit.prevent="createCourse"
        >
          <UFormField
            label="New course title"
            :error="titleError ?? undefined"
          >
            <UInput
              v-model="title"
              maxlength="120"
              class="w-72"
            />
          </UFormField>
          <UFormField
            label="Slug (course page address)"
            :error="slugError ?? undefined"
          >
            <UInput
              v-model="slug"
              maxlength="80"
              class="w-60"
              @input="slugEdited = true"
            />
          </UFormField>
          <UButton
            type="submit"
            class="mt-6"
            icon="i-lucide-plus"
            :loading="creating"
            :disabled="!title || Boolean(titleError || slugError)"
          >
            Create draft
          </UButton>
        </form>
      </section>

      <section class="mt-4 border border-default bg-default p-5">
        <h2 class="text-base font-semibold">
          Categories
        </h2>
        <CategoryManager class="mt-3" />
      </section>

      <section class="mt-4 border border-default bg-default p-5">
        <h2 class="text-base font-semibold">
          Stats
        </h2>
        <p class="mt-1 text-sm text-muted">
          Learners, lesson completions and exam pass rate for each course.
        </p>
        <UButton
          to="/author/stats"
          class="mt-3"
          color="neutral"
          variant="outline"
          icon="i-lucide-chart-column"
          label="See stats"
          data-testid="author-stats-link"
        />
      </section>

      <section class="mt-4 border border-default bg-default p-5">
        <h2 class="text-base font-semibold">
          Nickname reports
        </h2>
        <p class="mt-1 text-sm text-muted">
          Learners flag bad nicknames on the leaderboard. You dismiss a report or reset the nickname.
        </p>
        <UButton
          to="/author/reports"
          class="mt-3"
          color="neutral"
          variant="outline"
          icon="i-lucide-flag"
          label="Review reports"
          data-testid="author-reports-link"
        />
      </section>

      <section class="mt-4 border border-default bg-default p-5">
        <h2 class="text-base font-semibold">
          Fix a certificate name
        </h2>
        <p class="mt-1 text-sm text-muted">
          For a typo a learner reported. It fixes that certificate, and the learner's saved name if it still has the typo.
        </p>
        <FixCertificateName class="mt-4" />
      </section>
    </template>
  </UContainer>
</template>
