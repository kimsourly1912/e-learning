<script setup lang="ts">
import { formatEstimatedTime } from "#shared/catalog";
import { EXAM_PASS_PERCENT } from "#shared/exams";
import { AdUnit, useAdSense } from "~/features/ads";
import { useAccountView, useSignedIn, useSignedInKnown } from "~/features/auth";
import AccountBenefits from "./AccountBenefits.vue";
import PublicOutline from "./PublicOutline.vue";
import { catalogPath } from "~/features/catalog/utils/links";
import { CourseProgress, requestMeSummary, useMeCourses } from "~/features/me";
import { GetCertificate } from "~/features/learn";
import { ReportCourse } from "~/features/reports";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { courseHref, parseCoursePath, playerLessonPath } from "#shared/utils/lesson-pages";

// A course page (server-rendered, cached briefly): description, outline with locks, what an account gets and
// "Start learning free" (spec "Catalog and course pages", sign-up prompts 1 and 3). Missing, draft and
// unpublished courses are a 404.

const route = useRoute();
const siteUrl = useRuntimeConfig().public.siteUrl;
const signedIn = useSignedIn();
// Until known (while the page hydrates), both views render and the <html> class picks one (decision 0043).
const { showMember, showVisitor, memberClass, visitorClass } = useAccountView();
const known = useSignedInKnown();
const rpc = useRpc();
// The course id from the address (decision 0054): a well-formed UUID, lower-cased; anything else is a 404.
const courseId = computed(() => parseCoursePath(route.path)?.courseId ?? null);

// Not found (missing, draft, unpublished or a malformed id) comes back as null; useAsyncData wraps other errors
// in its own error, which loses the API's code.
const { data: course, error } = await useAsyncData(
  () => `course:${courseId.value ?? ""}`,
  async () => {
    if (!courseId.value) return null;
    try {
      return await rpc.course.getPublic({ id: courseId.value });
    } catch (caught) {
      if (["COURSE_NOT_FOUND", "VALIDATION_FAILED"].includes(rpcErrorCode(caught))) return null;
      throw caught;
    }
  },
);
if (error.value) throw createError({ statusCode: 500, statusMessage: "Something went wrong", fatal: import.meta.client });
if (!course.value) throw createError({ statusCode: 404, statusMessage: "Course not found", fatal: import.meta.client });
// Only a course that exists gets the AdSense loader: a "not found" page carries no ads (AdSense keeps ads off error
// pages), and a tag added before the throw would stay in the error page's head.
useAdSense();

const facts = computed(() => {
  if (!course.value || course.value.lessonCount === 0) return "No lessons yet";
  const { lessonCount, estimatedSeconds } = course.value;
  return `${lessonCount === 1 ? "1 lesson" : `${lessonCount} lessons`} · about ${formatEstimatedTime(estimatedSeconds)}`;
});
// After the page loads in the browser: this learner's progress in the course, if they started it.
const { me, progressOf, ownsCourse } = useMeCourses(() => (course.value ? [course.value.id] : []));
const progress = computed(() => (course.value ? progressOf(course.value.id) : null));
// With the exam off (M21) the learner gets the certificate here: the panel shows the server's state and asks for a
// fresh summary after a name is saved or Get certificate is pressed.
const certificate = computed(() => progress.value?.certificate ?? null);
function refreshProgress() {
  if (course.value) void requestMeSummary({ courseIds: [course.value.id] });
}
// The lesson's own address from the outline (lessonHref); the player address for a
// lesson the outline doesn't list, which the server sends on if it has moved.
const startPath = computed(() => {
  if (!course.value) return null;
  const lessonId = progress.value?.continueLessonId ?? course.value.firstLessonId;
  if (!lessonId) return null;
  const listed = course.value.sections.flatMap((section) => section.lessons).find((lesson) => lesson.id === lessonId);
  return listed?.href ?? playerLessonPath({ courseId: course.value.id, lessonId });
});

const pageUrl = computed(() => `${siteUrl}${courseHref(course.value?.id ?? courseId.value ?? "")}`);
useSeoMeta({
  title: () => `${course.value?.title ?? "Course"} · E-learning`,
  description: () => course.value?.summary || course.value?.description.slice(0, 160) || "A free course on E-learning.",
  ogTitle: () => course.value?.title ?? "Course",
  ogDescription: () => course.value?.summary || "A free course on E-learning.",
  ogType: "website",
  ogUrl: () => pageUrl.value,
  ogImage: () => (course.value?.coverUrl ? `${siteUrl}${course.value.coverUrl}` : undefined),
  twitterCard: () => (course.value?.coverUrl ? "summary_large_image" : "summary"),
});
useHead({ link: [{ rel: "canonical", href: () => pageUrl.value }] });
</script>

<template>
  <UContainer v-if="course">
    <!-- Three blocks: from `lg` the aside is column 2 beside the other two (rows `auto 1fr`, so a tall aside never
         opens a gap under the title). Below `lg` the aside is `contents`: the start box follows the title, and
         `order` puts the rest of the aside after the outline. -->
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr] lg:gap-y-0">
      <div class="min-w-0">
        <NuxtLink
          :to="catalogPath({ category: course.category.slug })"
          class="text-2xs font-medium uppercase tracking-label text-muted break-words hover:underline"
        >
          {{ course.category.name }}
        </NuxtLink>
        <h1 class="mt-2 text-3xl font-semibold tracking-tight break-words">
          {{ course.title }}
        </h1>
        <p
          v-if="course.authorName"
          class="mt-2 text-sm text-muted break-words"
          data-testid="course-author"
        >
          By {{ course.authorName }}
        </p>
        <p
          v-if="course.summary"
          class="mt-3 text-base text-muted break-words"
        >
          {{ course.summary }}
        </p>
      </div>

      <aside class="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block lg:space-y-4">
        <section class="border border-default bg-default p-5">
          <p
            class="text-sm font-medium tabular-nums"
            data-testid="course-facts"
          >
            {{ facts }}
          </p>
          <p class="mt-2 text-sm text-muted">
            <template v-if="course.examEnabled">
              Pass the final exam ({{ EXAM_PASS_PERCENT }}% or more) to earn a certificate.
            </template>
            <template v-else>
              Finish every lesson and press Get certificate to earn a certificate.
            </template>
          </p>
          <div class="mt-4">
            <!-- The lesson player has its own CSP (YouTube and Vimeo), so this is a full page load. -->
            <UButton
              v-if="startPath"
              :href="startPath"
              external
              block
              data-testid="start-learning"
            >
              <template v-if="progress">
                Continue learning
              </template>
              <template v-else>
                <span
                  v-if="showMember"
                  :class="memberClass"
                >Start learning</span>
                <span
                  v-if="showVisitor"
                  :class="visitorClass"
                >Start learning free</span>
              </template>
            </UButton>
            <p
              v-else
              class="text-muted"
              data-testid="no-lessons"
            >
              No lessons yet. Check back soon.
            </p>
          </div>
          <CourseProgress
            v-if="progress"
            :progress="progress"
          />
          <GetCertificate
            v-if="progress && certificate"
            :course-id="course.id"
            :state="certificate.state"
            :certificate-id="certificate.certificateId"
            :lessons-left="progress.lessonCount - progress.completedCount"
            @changed="refreshProgress"
          />
        </section>
        <div class="order-last space-y-4">
          <!-- From the summary, after the page is running: visitors see neither, so the cached HTML is theirs. An admin
               goes to the admin's list; anyone else who doesn't own the course may report it. -->
          <UButton
            v-if="me?.isAdmin"
            :to="{ path: '/admin/courses', query: { courseId: course.id } }"
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-lucide-shield"
            label="Manage in admin"
            data-testid="manage-in-admin"
          />
          <ReportCourse
            v-else-if="me && ownsCourse(course.id) === false"
            :key="course.id"
            :course-id="course.id"
          />
          <AccountBenefits
            v-if="showVisitor"
            :class="visitorClass"
          />
          <AdUnit />
        </div>
      </aside>

      <div
        class="min-w-0 space-y-8 empty:hidden"
        :class="course.coverUrl ? 'lg:mt-6' : 'lg:mt-8'"
      >
        <CoverImage
          v-if="course.coverUrl"
          :src="course.coverUrl"
          eager
          class="aspect-video w-full border border-default"
        />

        <section v-if="course.description">
          <h2 class="text-base font-semibold">
            About this course
          </h2>
          <p class="mt-3 whitespace-pre-line break-words">
            {{ course.description }}
          </p>
        </section>

        <section v-if="course.sections.length > 0">
          <h2 class="text-base font-semibold">
            Course outline
          </h2>
          <PublicOutline
            class="mt-4"
            :sections="course.sections"
            :signed-in="known ? signedIn : null"
            :completed-lesson-ids="progress?.completedLessonIds ?? []"
          />
        </section>
      </div>
    </div>
  </UContainer>
</template>
