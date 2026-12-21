<script setup lang="ts">
import { ApiKeyGuide, API_KEY_GUIDE_PATH } from "~/features/api-keys";
import { COURSE_FORMAT_DOWNLOADS, CourseCheckBox, EXAMPLE_FILES, example, limitLines, manifest } from "~/features/course-format";

// The public course file format (M19, decision 0056), for authors and for the AI agents that write courses for them.
// Server-rendered from /course-format/v1.json, so it says exactly what the check enforces. Indexable like the other
// public pages (the site-wide switch decides), no ads, strict CSP: it holds text and one file box.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const title = "Course file format (course/v1) · E-learning";
const description = "How to write a whole course as one .zip for E-learning: course.json, lesson files and images, the limits, the problems a check reports and how to fix them. Check a file here, without an account.";

useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
useHead({ link: [{ rel: "canonical", href: `${siteUrl}/course-format` }] });

const limits = limitLines(manifest.limits);
</script>

<template>
  <UContainer class="max-w-4xl space-y-10 py-12">
    <header class="space-y-3">
      <h1 class="text-3xl font-semibold">
        Course file format
      </h1>
      <p class="text-muted">
        {{ manifest.about }}
      </p>
      <p class="text-muted">
        <span class="font-mono">{{ manifest.format }}</span>. {{ manifest.versioning }}
      </p>
      <p class="text-muted">
        To import one, sign in as the author and choose “Import course” in the
        <NuxtLink
          to="/author"
          class="underline"
        >author area</NuxtLink>.
        To send a course from an AI agent or a terminal instead, see
        <NuxtLink
          :to="API_KEY_GUIDE_PATH"
          class="underline"
          data-testid="course-format-guide-link"
        >Use an API key</NuxtLink>.
        For a single lesson, see the
        <NuxtLink
          to="/lesson-format"
          class="underline"
        >lesson file format</NuxtLink>.
      </p>
    </header>

    <section
      class="space-y-3"
      aria-labelledby="files-heading"
    >
      <h2
        id="files-heading"
        class="text-xl font-semibold"
      >
        Files for tools and AI agents
      </h2>
      <ul class="divide-y divide-default border border-default bg-default">
        <li
          v-for="file in COURSE_FORMAT_DOWNLOADS"
          :key="file.path"
          class="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3"
        >
          <a
            :href="file.path"
            class="font-mono text-sm underline"
          >{{ file.label }}</a>
          <span class="text-sm text-muted">{{ file.note }}</span>
        </li>
      </ul>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="zip-heading"
    >
      <h2
        id="zip-heading"
        class="text-xl font-semibold"
      >
        What goes in the zip
      </h2>
      <ul class="list-disc space-y-1 pl-5 text-muted">
        <li
          v-for="line in manifest.package.layout"
          :key="line"
        >
          {{ line }}
        </li>
      </ul>
      <p class="text-muted">
        {{ manifest.package.paths }} {{ manifest.package.wrapperFolder }}
      </p>
      <p class="text-muted">
        <strong class="font-semibold text-default">Refused:</strong> {{ manifest.package.refused }}
        <strong class="font-semibold text-default">Skipped:</strong> {{ manifest.package.skipped }}
        <strong class="font-semibold text-default">Ignored:</strong> {{ manifest.package.ignored }}
      </p>
      <p class="text-muted">
        The example course has these files:
        <template
          v-for="(file, index) in EXAMPLE_FILES"
          :key="file.path"
        >
          <a
            :href="file.path"
            class="font-mono text-sm underline"
          >{{ file.label }}</a>{{ index < EXAMPLE_FILES.length - 1 ? ", " : "." }}
        </template>
      </p>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="course-json-heading"
    >
      <h2
        id="course-json-heading"
        class="text-xl font-semibold"
      >
        course.json
      </h2>
      <p class="text-muted">
        {{ manifest.courseJson.rules }} A
        <a
          href="/course-format/course.schema.json"
          class="underline"
        >JSON Schema</a> is available.
      </p>
      <ul class="divide-y divide-default border border-default bg-default">
        <li
          v-for="(rule, kind) in manifest.courseJson.lessons"
          :key="kind"
          class="space-y-1 px-4 py-3"
          :data-testid="`course-format-lesson-${kind}`"
        >
          <p class="text-sm font-semibold capitalize">
            {{ kind }} lesson
          </p>
          <p class="font-mono text-xs break-words text-muted">
            {{ rule }}
          </p>
        </li>
      </ul>
      <p class="text-muted">
        {{ manifest.courseJson.questions }}
      </p>
      <p class="text-muted">
        This is
        <a
          href="/course-format/example/course.json"
          class="underline"
        >example/course.json</a>, which passes the check.
      </p>
      <pre
        class="overflow-x-auto border border-default bg-muted p-4 font-mono text-xs"
        tabindex="0"
        aria-label="example/course.json"
        data-testid="course-format-example"
      ><code>{{ example }}</code></pre>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="lessons-heading"
    >
      <h2
        id="lessons-heading"
        class="text-xl font-semibold"
      >
        Lesson files
      </h2>
      <p class="text-muted">
        Each document lesson is a
        <NuxtLink
          to="/lesson-format"
          class="underline"
        >lesson file</NuxtLink>
        ({{ manifest.lessonFiles.format }}). {{ manifest.lessonFiles.minutes }} {{ manifest.lessonFiles.images }} {{ manifest.lessonFiles.ignoredFields }}
      </p>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="limits-heading"
    >
      <h2
        id="limits-heading"
        class="text-xl font-semibold"
      >
        Limits
      </h2>
      <ul
        class="list-disc space-y-1 pl-5 text-muted"
        data-testid="course-format-limits"
      >
        <li
          v-for="line in limits"
          :key="line"
        >
          {{ line }}
        </li>
      </ul>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="problems-heading"
    >
      <h2
        id="problems-heading"
        class="text-xl font-semibold"
      >
        Problems and how to fix them
      </h2>
      <p class="text-muted">
        A check lists up to {{ manifest.check.limits.maxProblems }} problems, each with the file and the place (section and lesson by number and title), and how many more there are. One problem means nothing is imported. A problem inside a lesson file uses the
        <NuxtLink
          to="/lesson-format"
          class="underline"
        >lesson file's problem codes</NuxtLink>.
      </p>
      <ul class="divide-y divide-default border border-default bg-default">
        <li
          v-for="problem in manifest.problems"
          :key="problem.code"
          class="space-y-1 px-4 py-3"
          :data-testid="`course-format-problem-${problem.code}`"
        >
          <code class="font-mono text-sm font-semibold">{{ problem.code }}</code>
          <p class="text-sm text-muted">
            {{ problem.fix }}
          </p>
        </li>
      </ul>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="check-heading"
    >
      <h2
        id="check-heading"
        class="text-xl font-semibold"
      >
        Check a file
      </h2>
      <p class="text-muted">
        Pick your .zip to see every problem an import would refuse it for. It is sent to
        <code class="font-mono text-sm">POST /api/course-format/v1/check</code>, which anyone can call with the zip as the body (up to {{ manifest.check.limits.callsPerMinutePerIp }} a minute from one connection).
      </p>
      <CourseCheckBox />
    </section>

    <ApiKeyGuide />
  </UContainer>
</template>
