<script setup lang="ts">
// The course editor while the course loads: the header, the tabs with an outline, and the aside of a wide screen.
</script>

<template>
  <LoadingSkeleton
    label="Loading the course"
    data-testid="course-editor-loading"
  >
    <div class="mb-6 space-y-3">
      <USkeleton class="h-3 w-24 motion-reduce:animate-none" />
      <USkeleton class="h-8 w-1/2 motion-reduce:animate-none" />
      <USkeleton class="h-4 w-2/3 motion-reduce:animate-none" />
    </div>
    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div class="min-w-0 space-y-4">
        <div class="flex gap-6 border-b border-default pb-3">
          <USkeleton
            v-for="tabSkeleton in 3"
            :key="tabSkeleton"
            class="h-5 w-20 motion-reduce:animate-none"
          />
        </div>
        <div>
          <USkeleton class="mb-3 h-4 w-2/3 motion-reduce:animate-none" />
          <div class="border border-default bg-default">
            <div class="flex items-center gap-2 border-b border-default p-4">
              <div class="flex-1 space-y-2">
                <USkeleton class="h-3 w-28 motion-reduce:animate-none" />
                <USkeleton class="h-5 w-1/3 motion-reduce:animate-none" />
              </div>
              <USkeleton
                v-for="action in 4"
                :key="action"
                class="size-7 motion-reduce:animate-none"
              />
            </div>
            <SkeletonRows
              :rows="3"
              :actions="3"
              :bordered="false"
            />
          </div>
        </div>
      </div>
      <div class="space-y-4 max-lg:hidden">
        <SkeletonPanel
          :fields="0"
          description
        />
        <div class="space-y-3 border border-default bg-default p-5">
          <USkeleton class="h-5 w-1/3 motion-reduce:animate-none" />
          <USkeleton class="aspect-video w-full motion-reduce:animate-none" />
          <USkeleton class="h-8 w-24 motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  </LoadingSkeleton>
</template>
