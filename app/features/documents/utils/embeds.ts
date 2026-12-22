import type { InjectionKey } from "vue";

/**
 * Whether `video-embed` blocks may load their player. The lesson player allows it (its CSP has the YouTube and Vimeo
 * frames). The author's page doesn't, so its preview shows the video block as a label instead of a blocked frame.
 */
export const EMBEDS_ALLOWED: InjectionKey<boolean> = Symbol("lesson-document-embeds");

/**
 * True in the author's editor preview: notes meant for the author (a diagram that can't be drawn) show only there.
 * Learners and visitors never see them.
 */
export const AUTHOR_VIEW: InjectionKey<boolean> = Symbol("lesson-document-author-view");
