# Authoring rules

- A lesson picture is sent only through `useLessonPictures`, which draws every file it didn't draw itself. Check:
  `tests/lesson-pictures.test.ts`.
- Cropper's `$ready()` can resolve before its own `load` handler, which then sizes the picture over yours: keep
  `initial-fit=""` in `PictureEditor.vue`. Only a real browser shows it. Check: `test/e2e/visual-editor.spec.ts`.
- The lesson form takes a new version only from an answer to this tab's own change: the version sent plus 1
  (`isOwnChange` in `utils/lesson-version.ts`). Check: `tests/lesson-editor-versions.test.ts`.
- One change of the course at a time (save, cover upload or removal, exam switch), decided in `useCourseEditor`
  (`runChange`): each sends the version the page holds. Check: `tests/course-editor-conflict.test.ts`.
