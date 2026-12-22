<script setup lang="ts">
import { API_KEY_EXPIRY_DAYS, API_KEY_MAX_ACTIVE } from "#shared/api-keys";
import { API_KEY_ENV, API_KEY_GUIDE_ANCHOR, GUIDE_ANSWERS, guideCommands } from "~/features/api-keys/utils/guide";
import GuideCode from "./GuideCode.vue";

// "Use an API key": the author's how-to for keys (decisions 0058, 0059 and 0073), the human twin of public/course-format/SKILL.md.
// Plain short sentences, no jargon without a line of explanation. The commands use the site's own address from its
// config (NUXT_PUBLIC_SITE_URL), so staging and production each show their own.

const siteUrl = useRuntimeConfig().public.siteUrl;
const commands = guideCommands({ siteUrl });
const days = API_KEY_EXPIRY_DAYS.join(", ");
</script>

<template>
  <section
    class="space-y-8"
    :aria-labelledby="API_KEY_GUIDE_ANCHOR"
    data-testid="api-key-guide"
  >
    <div class="space-y-3">
      <h2
        :id="API_KEY_GUIDE_ANCHOR"
        class="scroll-mt-20 text-xl font-semibold"
      >
        Use an API key
      </h2>
      <p class="text-muted">
        This part is for authors. You do not need to know how to code. Follow the steps in order.
      </p>
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        What a key is for
      </h3>
      <p class="text-muted">
        An API key is a long secret password for one job. It lets an AI agent send a course file to your drafts.
        You can also use it yourself from a terminal. Nobody has to open the site.
      </p>
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        What a key can do and can't do
      </h3>
      <ul class="list-disc space-y-1 pl-5 text-muted">
        <li>Every key can import a course file as a new draft.</li>
        <li>A key with the “Replace drafts” option can also replace a draft with a new file.</li>
        <li>That option also lets the key see a list of your courses with their titles, drafts included.</li>
        <li>
          On a course that is already live, “replace” does not change what learners see. It fills the course's
          private update. You still review it and publish it yourself.
        </li>
        <li>A key can never publish, delete, edit single lessons, or read lessons, questions or answers.</li>
      </ul>
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        Make a key
      </h3>
      <ol class="list-decimal space-y-1 pl-5 text-muted">
        <li>Sign in to your author account. You must have signed in within the last 24 hours. If not, sign in again.</li>
        <li>
          Open the
          <NuxtLink
            to="/author/api-keys"
            class="underline"
          >API keys page</NuxtLink>
          and press “Create API key”.
        </li>
        <li>Type a name, for example the name of the agent. It helps you tell your keys apart.</li>
        <li>Choose how long the key lasts: {{ days }} days. A shorter time is safer.</li>
        <li>Turn on “Replace drafts” only if the key must replace a course later.</li>
        <li>
          Copy the key at once. It is shown only one time. If you lose it, make a new one.
          You can have {{ API_KEY_MAX_ACTIVE }} keys.
        </li>
      </ol>
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        Keep it safe
      </h3>
      <p class="text-muted">
        The key works like your password for this one job. Never put it in a file, a chat or a commit.
        Put it in an environment variable called <code class="font-mono text-sm">{{ API_KEY_ENV }}</code>.
        An environment variable is a name your computer remembers for as long as the terminal window is open.
        Type the command below in the terminal, with your own key in place of <code class="font-mono text-sm">el_...</code>.
      </p>
      <p class="text-sm font-medium">
        Windows (PowerShell)
      </p>
      <GuideCode
        :code="commands.setKeyPowerShell"
        label="Set the key in PowerShell"
      />
      <p class="text-sm font-medium">
        macOS and Linux
      </p>
      <GuideCode
        :code="commands.setKeyUnix"
        label="Set the key on macOS or Linux"
      />
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        Give it to an AI agent
      </h3>
      <ol class="list-decimal space-y-1 pl-5 text-muted">
        <li>
          Set the variable in a terminal window (the step above).
          Start the agent from that same window, so it can read the variable.
        </li>
        <li>Tell the agent to read this site's instructions file. You can paste this sentence:</li>
      </ol>
      <GuideCode
        :code="commands.agentSentence"
        label="Sentence to paste to your agent"
      />
      <p class="text-muted">
        The agent reads the file, writes the course, checks it and sends it to your drafts. Then you open the draft
        and review it.
      </p>
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        Do it yourself
      </h3>
      <p class="text-muted">
        You need a folder with your course files, here called <code class="font-mono text-sm">my-course</code>.
        <code class="font-mono text-sm">course.json</code> must be directly inside it. The
        <a
          href="#zip-heading"
          class="underline"
        >format above</a> says what goes in. The commands use
        <code class="font-mono text-sm">curl</code>, a tool that sends a file to a web address.
        It is already on Windows 10 and later, macOS and most Linux systems.
      </p>

      <h4 class="text-sm font-semibold">
        1. Zip the folder
      </h4>
      <p class="text-sm font-medium">
        Windows (PowerShell)
      </p>
      <GuideCode
        :code="commands.zipPowerShell"
        label="Zip the folder in PowerShell"
      />
      <p class="text-sm font-medium">
        macOS and Linux
      </p>
      <GuideCode
        :code="commands.zipUnix"
        label="Zip the folder on macOS or Linux"
      />

      <h4 class="text-sm font-semibold">
        2. Check the file
      </h4>
      <p class="text-muted">
        No key is needed. Repeat until the answer says <code class="font-mono text-sm">"ok": true</code>.
        Any problem it lists tells you what to fix.
      </p>
      <p class="text-sm font-medium">
        Windows (PowerShell)
      </p>
      <GuideCode
        :code="commands.checkPowerShell"
        label="Check the file in PowerShell"
      />
      <p class="text-sm font-medium">
        macOS and Linux
      </p>
      <GuideCode
        :code="commands.checkUnix"
        label="Check the file on macOS or Linux"
      />

      <h4 class="text-sm font-semibold">
        3. Import it as a new draft
      </h4>
      <p class="text-muted">
        Every import makes a new draft. To change a course you already imported, use replace (next step).
      </p>
      <p class="text-sm font-medium">
        Windows (PowerShell)
      </p>
      <GuideCode
        :code="commands.importPowerShell"
        label="Import the course in PowerShell"
      />
      <p class="text-sm font-medium">
        macOS and Linux
      </p>
      <GuideCode
        :code="commands.importUnix"
        label="Import the course on macOS or Linux"
      />

      <h4 class="text-sm font-semibold">
        4. Replace a course you imported before
      </h4>
      <p class="text-muted">
        The key needs the “Replace drafts” option. First list your courses, to get the newest numbers:
      </p>
      <p class="text-sm font-medium">
        Windows (PowerShell)
      </p>
      <GuideCode
        :code="commands.listPowerShell"
        label="List your courses in PowerShell"
      />
      <p class="text-sm font-medium">
        macOS and Linux
      </p>
      <GuideCode
        :code="commands.listUnix"
        label="List your courses on macOS or Linux"
      />
      <p class="text-muted">
        Then change <code class="font-mono text-sm">YOUR_COURSE_ID</code> and
        <code class="font-mono text-sm">YOUR_VERSION</code> below to the
        <code class="font-mono text-sm">courseId</code> and <code class="font-mono text-sm">version</code> of your course.
      </p>
      <p class="text-sm font-medium">
        Windows (PowerShell)
      </p>
      <GuideCode
        :code="commands.replacePowerShell"
        label="Replace the course in PowerShell"
      />
      <p class="text-sm font-medium">
        macOS and Linux
      </p>
      <GuideCode
        :code="commands.replaceUnix"
        label="Replace the course on macOS or Linux"
      />
      <p class="text-muted">
        If the course has a private update, the list shows an
        <code class="font-mono text-sm">updateId</code>. Send it too:
      </p>
      <p class="text-sm font-medium">
        Windows (PowerShell)
      </p>
      <GuideCode
        :code="commands.replaceUpdatePowerShell"
        label="Replace the private update in PowerShell"
      />
      <p class="text-sm font-medium">
        macOS and Linux
      </p>
      <GuideCode
        :code="commands.replaceUpdateUnix"
        label="Replace the private update on macOS or Linux"
      />
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        What you get back
      </h3>
      <p class="text-muted">
        A good answer has these things:
      </p>
      <ul class="list-disc space-y-1 pl-5 text-muted">
        <li><code class="font-mono text-sm">courseId</code>: the number of your course.</li>
        <li><code class="font-mono text-sm">version</code>: a number that grows each time the course changes.</li>
        <li><code class="font-mono text-sm">updateId</code>: the private update that was filled, or null for a draft.</li>
        <li><code class="font-mono text-sm">editUrl</code>: the page where you open the draft (an import only).</li>
      </ul>
      <p class="text-muted">
        Keep <code class="font-mono text-sm">courseId</code>, <code class="font-mono text-sm">version</code> and
        <code class="font-mono text-sm">updateId</code>. The site uses them to be sure nobody else changed the course in
        between. After every replace, keep the new ones.
      </p>
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        Common answers
      </h3>
      <div class="overflow-x-auto border border-default bg-default">
        <table
          class="w-full text-left text-sm"
          data-testid="api-key-guide-answers"
        >
          <thead class="border-b border-default bg-muted">
            <tr>
              <th class="px-4 py-2 font-semibold">
                Answer
              </th>
              <th class="px-4 py-2 font-semibold">
                What it means
              </th>
              <th class="px-4 py-2 font-semibold">
                What to do
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr
              v-for="answer in GUIDE_ANSWERS"
              :key="answer.status"
            >
              <td class="px-4 py-2 align-top font-mono font-semibold">
                {{ answer.status }}
              </td>
              <td class="px-4 py-2 align-top text-muted">
                {{ answer.means }}
              </td>
              <td class="px-4 py-2 align-top text-muted">
                {{ answer.todo }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="space-y-3">
      <h3 class="text-base font-semibold">
        If a key leaks
      </h3>
      <p class="text-muted">
        Open the
        <NuxtLink
          to="/author/api-keys"
          class="underline"
        >API keys page</NuxtLink>
        and press “Revoke” next to the key. It stops working at once.
      </p>
      <p class="text-muted">
        At most, someone with the key could have made new drafts. With the “Replace drafts” option, they could also
        have seen the titles of all your courses, overwritten your drafts or filled a live course's private update.
        They can't publish, delete, edit single lessons, or read lessons, questions or answers. Learners see nothing until
        you publish.
      </p>
    </div>
  </section>
</template>
