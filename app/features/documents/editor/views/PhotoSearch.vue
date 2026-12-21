<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { photoQuerySchema } from "#shared/courses";
import { IMAGE_UPLOADS, photoSource } from "~/features/documents/editor/image-uploads";
import type { ImageSource, Photo } from "~/features/documents/editor/image-uploads";

// Free photos from Pexels (decision 0062). It searches on Enter or the button, not while typing: the site shares 200
// searches an hour. Pexels asks for a clear link to it and a credit for each photographer.

const emit = defineEmits<{ pick: [source: ImageSource] }>();
const uploads = inject(IMAGE_UPLOADS, null);

const schema = v.object({ query: photoQuerySchema });
const state = reactive({ query: "" });

/** The words the photos below were found with: "Show more" goes on with them, whatever is typed since. */
const searched = ref("");
const photos = ref<Photo[]>([]);
const nextPage = ref<number | null>(null);
const searching = ref(false);
const message = ref("");

async function load(options: { query: string; page: number }) {
  const { query, page } = options;
  if (!uploads?.searchPhotos || searching.value) return;
  searching.value = true;
  message.value = "";
  const result = await uploads.searchPhotos({ query, page });
  searching.value = false;
  if (!result.ok) {
    message.value = result.message;
    return;
  }
  searched.value = query;
  photos.value = page === 1 ? result.photos : [...photos.value, ...result.photos];
  nextPage.value = result.nextPage;
  if (photos.value.length === 0) message.value = `No photos for "${query}". Try other words.`;
}

function onSearch(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  void load({ query: event.data.query, page: 1 });
}
</script>

<template>
  <div class="mt-3 space-y-3">
    <UForm
      :validate-on="[]"
      :schema="schema"
      :state="state"
      @submit="onSearch"
    >
      <UFormField name="query">
        <div class="flex gap-2">
          <UInput
            v-model="state.query"
            icon="i-lucide-search"
            placeholder="Search free photos"
            aria-label="Search free photos"
            autofocus
            class="min-w-0 flex-1"
            data-testid="photo-query"
          />
          <UButton
            type="submit"
            label="Search"
            :loading="searching"
          />
        </div>
      </UFormField>
    </UForm>

    <p
      aria-live="polite"
      class="text-sm text-muted empty:hidden"
      data-testid="photo-message"
    >
      {{ message }}
    </p>

    <div
      v-if="photos.length > 0"
      class="max-h-96 space-y-3 overflow-y-auto"
    >
      <ul class="grid grid-cols-2 gap-2 @xs:grid-cols-3 @lg:grid-cols-4">
        <li
          v-for="photo in photos"
          :key="photo.id"
          class="min-w-0"
        >
          <UButton
            color="neutral"
            variant="ghost"
            class="block w-full p-0"
            :aria-label="`Add photo: ${photo.alt || 'no description'}, by ${photo.photographer}`"
            data-testid="photo"
            @click="emit('pick', photoSource(photo))"
          >
            <img
              :src="photo.preview"
              alt=""
              class="aspect-7/5 w-full object-cover"
            >
          </UButton>
          <NuxtLink
            :to="photo.pageUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="block truncate text-2xs text-muted hover:underline"
          >
            {{ photo.photographer }}
          </NuxtLink>
        </li>
      </ul>
      <UButton
        v-if="nextPage !== null"
        color="neutral"
        variant="outline"
        size="sm"
        block
        label="Show more"
        :loading="searching"
        @click="load({ query: searched, page: nextPage })"
      />
    </div>

    <p class="text-xs text-muted">
      <NuxtLink
        to="https://www.pexels.com"
        target="_blank"
        rel="noopener noreferrer"
        class="underline"
      >Photos provided by Pexels</NuxtLink>. The one you pick is copied into this lesson.
    </p>
  </div>
</template>
