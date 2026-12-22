<script setup lang="ts">
import { LESSON_FORMAT_CHECK_PATH } from "#shared/documents/lesson-file";
import { FORMAT_FILES, FormatCheckBox, example, fieldRule, manifest, propRule } from "~/features/lesson-format";

// The public lesson file format (M18, decision 0052), for authors and for the AI agents that write lessons for them.
// Server-rendered from /lesson-format/v1.json, so it lists exactly the blocks the check allows. Indexable like the other
// public pages (the site-wide switch decides), no ads, strict CSP: it holds text and one form.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const title = "Lesson file format (lesson/v1) · E-learning";
const description = "How to write a lesson file for E-learning: the front matter, every block that is allowed, the problems a check reports and how to fix them. Check a file here, without an account.";

useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
useHead({ link: [{ rel: "canonical", href: `${siteUrl}/lesson-format` }] });

const checkUrl = `${siteUrl}${LESSON_FORMAT_CHECK_PATH}`;

const KIND_LABELS: Record<string, string> = { block: "Block", inline: "Inline", component: "Component" };
</script>

<template>
  <UContainer class="max-w-4xl space-y-10 py-12">
    <header class="space-y-3">
      <h1 class="text-3xl font-semibold">
        Lesson file format
      </h1>
      <p class="text-muted">
        {{ manifest.about }}
      </p>
      <p class="text-muted">
        <span class="font-mono">{{ manifest.format }}</span>. {{ manifest.versioning }}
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
          v-for="file in FORMAT_FILES"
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
      aria-labelledby="look-heading"
    >
      <h2
        id="look-heading"
        class="text-xl font-semibold"
      >
        What a file looks like
      </h2>
      <p class="text-muted">
        A short front matter block between two <code class="font-mono">---</code> lines, then the lesson in Markdown. This is
        <a
          href="/lesson-format/example.md"
          class="underline"
        >example.md</a>, which uses every block and passes the check.
      </p>
      <pre
        class="overflow-x-auto border border-default bg-muted p-4 font-mono text-xs"
        tabindex="0"
        aria-label="example.md"
        data-testid="format-example"
      ><code>{{ example }}</code></pre>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="front-matter-heading"
    >
      <h2
        id="front-matter-heading"
        class="text-xl font-semibold"
      >
        Front matter
      </h2>
      <p class="text-muted">
        {{ manifest.frontMatter.rules }} A
        <a
          href="/lesson-format/front-matter.schema.json"
          class="underline"
        >JSON Schema</a> is available.
      </p>
      <ul class="divide-y divide-default border border-default bg-default">
        <li
          v-for="field in manifest.frontMatter.fields"
          :key="field.name"
          class="space-y-1 px-4 py-3"
          :data-testid="`format-field-${field.name}`"
        >
          <p class="flex flex-wrap items-center gap-2">
            <code class="font-mono text-sm font-semibold">{{ field.name }}</code>
            <UBadge
              :color="field.required ? 'primary' : 'neutral'"
              variant="outline"
              :label="field.required ? 'required' : field.deprecated ? 'deprecated' : 'optional'"
            />
          </p>
          <p class="text-sm text-muted">
            {{ fieldRule(field) }}<template v-if="field.note">
              . {{ field.note }}
            </template>
          </p>
        </li>
      </ul>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="blocks-heading"
    >
      <h2
        id="blocks-heading"
        class="text-xl font-semibold"
      >
        Blocks
      </h2>
      <p class="text-muted">
        Only these blocks are allowed. Anything else is reported by the check.
      </p>
      <ul class="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>Headings: {{ manifest.body.headings }}</li>
        <li>Links: {{ manifest.body.links }}</li>
        <li>Images: {{ manifest.body.images }}</li>
        <li>Code languages: {{ manifest.body.codeLanguages.join(", ") }}.</li>
        <li>{{ manifest.body.html }}</li>
      </ul>
      <article
        v-for="block in manifest.blocks"
        :key="block.id"
        class="space-y-2 border border-default bg-default p-4"
        :data-testid="`format-block-${block.id}`"
      >
        <h3 class="flex flex-wrap items-center gap-2 text-base font-semibold">
          {{ block.label }}
          <UBadge
            color="neutral"
            variant="outline"
            :label="KIND_LABELS[block.kind] ?? block.kind"
          />
        </h3>
        <pre
          v-if="block.snippet"
          class="overflow-x-auto bg-muted p-3 font-mono text-xs"
          tabindex="0"
          :aria-label="`${block.label} snippet`"
        ><code>{{ block.snippet }}</code></pre>
        <p
          v-else
          class="text-sm text-muted"
        >
          Written inside the text, not as a block of its own. Becomes
          {{ block.elements.map((element) => element.tag).join(", ") }}.
        </p>
        <template
          v-for="element in block.elements"
          :key="element.tag"
        >
          <dl
            v-if="element.props"
            class="space-y-1 text-sm"
          >
            <div
              v-for="(prop, name) in element.props"
              :key="name"
            >
              <dt class="inline font-mono">
                {{ name }}
              </dt>
              <dd class="inline text-muted">
                : {{ propRule({ name, prop, required: element.required?.includes(name) ?? false }).text }}
              </dd>
            </div>
          </dl>
        </template>
      </article>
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
        The check lists every problem at once. A problem in the front matter has a line number.
      </p>
      <ul class="divide-y divide-default border border-default bg-default">
        <li
          v-for="problem in manifest.problems"
          :key="problem.code"
          class="space-y-1 px-4 py-3"
          :data-testid="`format-problem-${problem.code}`"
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
        The same check runs from a script: <code class="font-mono">{{ manifest.check.method }} {{ checkUrl }}</code>
        with the file as <code class="font-mono">text/markdown</code> or as JSON. At most
        {{ manifest.check.limits.callsPerMinutePerIp }} checks a minute.
      </p>
      <FormatCheckBox />
    </section>
  </UContainer>
</template>
