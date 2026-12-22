// Public door of the app's course-format feature: the /course-format page's manifest view and its "Check a file" box.
// The page itself (components/CourseFormatPage.vue) is imported only by its route file.
export { default as CourseCheckBox } from "./components/CourseCheckBox.vue";
export { COURSE_FORMAT_DOWNLOADS, EXAMPLE_FILES, example, limitLines, manifest } from "./utils/manifest";
export type { CourseFormatManifest } from "./utils/manifest";
