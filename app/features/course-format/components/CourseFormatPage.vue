<script setup lang="ts">
import { ApiKeyGuide, API_KEY_GUIDE_ANCHOR, GuideCode } from "~/features/api-keys";
import { COURSE_FORMAT_DOWNLOADS, EXAMPLE_FILES, example, limitLines, manifest } from "~/features/course-format/utils/manifest";
import CourseCheckBox from "./CourseCheckBox.vue";

// The /course-format page: first how to have an AI make a course (M26, /ai.md), then the course file format, rendered
// from /course-format/v1.json so it says exactly what the check enforces, then where the API key docs are.

// The site's own address from its config (NUXT_PUBLIC_SITE_URL), so staging and production each show their own.
const { siteUrl } = useRuntimeConfig().public;
const aiMessage = `Make a course about <your topic>. Follow ${siteUrl}/ai.md`;
const chatMessage = `Read ${siteUrl}/lesson-format/SKILL.md (the part on whole courses) and ${siteUrl}/course-format/v1.json. Then make a course about <your topic> as a .zip file I can download.`;

const limits = limitLines(manifest.limits);
</script>

<template>
  <UContainer class="max-w-4xl space-y-10 py-12">
    <section
      class="space-y-3"
      aria-labelledby="ai-heading"
    >
      <h1
        id="ai-heading"
        class="text-3xl font-semibold tracking-tight"
      >
        Make a course with AI
      </h1>
      <p class="text-muted">
        This works with AI apps that can run commands, such as Claude Code, Codex, Cursor and Gemini CLI. You need an
        author account. There is nothing to install.
      </p>
      <ol class="list-decimal space-y-1 pl-5">
        <li>Copy the message below, put your topic in it and send it to your AI.</li>
        <li>Your AI shows a code and a link. Open the link, sign in, check that the code is the same and press Allow.</li>
        <li>
          Your AI sends the course as a draft. Open it in the
          <NuxtLink
            to="/author"
            class="underline"
          >author area</NuxtLink>,
          check it and publish it yourself.
        </li>
      </ol>
      <GuideCode
        :code="aiMessage"
        label="Message to paste to your AI"
      />
    </section>

    <section
      class="space-y-3"
      aria-labelledby="chat-heading"
    >
      <h2
        id="chat-heading"
        class="text-xl font-semibold"
      >
        Chat apps that can't run commands
      </h2>
      <p class="text-muted">
        Ask your chat app for the course file, one .zip in the format below. Check it with
        <a
          href="#check-heading"
          class="underline"
        >Check a file</a>
        on this page, then choose “Import course” in the
        <NuxtLink
          to="/author"
          class="underline"
        >author area</NuxtLink>.
      </p>
      <GuideCode
        :code="chatMessage"
        label="Message to paste to your chat app"
      />
      <p class="text-muted">
        If it can't open the links, download the two files and attach them.
      </p>
    </section>

    <header class="space-y-3">
      <h2 class="text-xl font-semibold">
        Course file format
      </h2>
      <p class="text-muted">
        {{ manifest.about }}
      </p>
      <p class="text-muted">
        <span class="font-mono">{{ manifest.format }}</span>. {{ manifest.versioning }}
      </p>
      <p class="text-muted">
        To send a course file from a terminal, see
        <a
          :href="`#${API_KEY_GUIDE_ANCHOR}`"
          class="underline"
          data-testid="course-format-guide-link"
        >Use an API key</a>.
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
