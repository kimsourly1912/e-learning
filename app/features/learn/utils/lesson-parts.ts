import { defineAsyncComponent } from "vue";
import VideoBox from "~/features/learn/components/VideoBox.vue";

// The video and quiz parts of the public lesson page, downloaded when first shown: a reading downloads neither. Made
// once here, so a part already downloaded is drawn at once on the next lesson.

export const VideoLesson = defineAsyncComponent({
  loader: () => import("~/features/learn/components/VideoLesson.vue"),
  loadingComponent: VideoBox,
  delay: 0,
});

export const QuizLesson = defineAsyncComponent(() => import("~/features/learn/components/QuizLesson.vue"));
