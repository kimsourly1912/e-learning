<script setup lang="ts">
import { useSignedIn } from "~/features/auth";
import { signInPath, signUpPath } from "~/features/catalog";
import { requestMeSummary, useMeSummary } from "~/features/me";

// The one header of every page (docs/design/new-look.md, section 2). The layouts decide how "signed in" is known;
// this only shows links. Hiding a link protects nothing: the server checks every request.

const props = defineProps<{
  /** "author": the author pages, which link back to the author area instead of My learning. */
  area?: "learner" | "author";
}>();

const route = useRoute();
const signedIn = useSignedIn();
const { me, pending } = useMeSummary();

// The streak and points chip and the avatar come from the signed-in summary, asked after the page loads (the page may
// add its course slugs to the same call). A visitor, an error or the author's account (no points) shows no chip.
onMounted(() => requestMeSummary());
const points = computed(() => me.value?.points ?? null);
const avatarId = computed(() => me.value?.profile?.avatarId ?? null);
// A signed-in learner's chip space is held while the answer is on its way, so the links don't move when it arrives.
const holdChipSpace = computed(() => props.area !== "author" && signedIn.value && pending.value);

// Pages a visitor reaches to sign in. Their own links keep the page's returnTo instead of pointing back at themselves;
// the sign-in and sign-up pages check that path before they use it.
const AUTH_PAGES = new Set(["/sign-in", "/sign-up", "/reset-password", "/verify-email"]);

const returnTo = computed(() => {
  if (!AUTH_PAGES.has(route.path)) return route.fullPath;
  const wanted = route.query.returnTo;
  return typeof wanted === "string" && wanted !== "" ? wanted : "/";
});
</script>

<template>
  <header class="border-b border-default bg-default">
    <UContainer class="flex h-14 items-center justify-between gap-4">
      <div class="flex items-center gap-6">
        <NuxtLink
          to="/"
          class="flex items-center gap-2 font-semibold text-highlighted"
        >
          <span
            aria-hidden="true"
            class="relative flex size-7 items-center justify-center bg-inverted text-sm text-inverted"
          >
            E
            <span class="absolute right-0 top-0 size-2 bg-secondary" />
          </span>
          E-learning
        </NuxtLink>
        <NuxtLink
          to="/courses"
          class="font-medium text-muted hover:text-highlighted"
          active-class="text-highlighted"
        >
          Courses
        </NuxtLink>
        <NuxtLink
          to="/leaderboard"
          class="font-medium text-muted hover:text-highlighted"
          active-class="text-highlighted"
        >
          Leaderboard
        </NuxtLink>
      </div>
      <!-- /settings and /sign-up show Turnstile and need their own CSP: plain links, full page loads. -->
      <nav class="flex items-center gap-4">
        <template v-if="props.area === 'author' || signedIn">
          <NuxtLink
            v-if="props.area === 'author'"
            to="/author"
            class="font-medium text-muted hover:text-highlighted"
          >
            Author area
          </NuxtLink>
          <NuxtLink
            v-else
            to="/my-learning"
            class="font-medium text-muted hover:text-highlighted"
          >
            My learning
          </NuxtLink>
          <div
            v-if="points"
            class="flex items-center gap-3 border border-default px-2.5 py-1 tabular-nums"
            data-testid="header-chip"
          >
            <span
              class="flex items-center gap-1 font-medium text-orange-700"
              :aria-label="`Streak: ${points.currentStreak} ${points.currentStreak === 1 ? 'day' : 'days'}`"
              data-testid="header-streak"
            >
              <UIcon
                name="i-lucide-flame"
                class="size-4"
              />
              {{ points.currentStreak }}
            </span>
            <span
              class="font-medium"
              data-testid="header-points"
            >{{ points.totalPoints }} pts</span>
          </div>
          <div
            v-else-if="holdChipSpace"
            aria-hidden="true"
            class="h-[30px] w-24"
          />
          <!-- A square avatar: the preset's SVG once the profile is known, a user icon until then (and when it is missing). -->
          <a
            href="/settings"
            aria-label="Settings"
            title="Settings"
            class="flex size-8 items-center justify-center border border-default bg-muted text-default"
          >
            <img
              v-if="avatarId"
              :src="`/avatars/${avatarId}.svg`"
              alt=""
              width="32"
              height="32"
              class="size-full"
              :data-avatar="avatarId"
              data-testid="header-avatar"
            >
            <UIcon
              v-else
              name="i-lucide-user"
              class="size-4"
            />
          </a>
        </template>
        <template v-else>
          <UButton
            :to="signInPath(returnTo)"
            color="neutral"
            variant="ghost"
            label="Sign in"
          />
          <UButton
            :href="signUpPath(returnTo)"
            external
            label="Sign up free"
          />
        </template>
      </nav>
    </UContainer>
  </header>
</template>
