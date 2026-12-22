# Authoring rules

- A lesson picture is sent only through `useLessonPictures`, which draws every file it didn't draw itself. Check:
  `tests/lesson-pictures.test.ts`.
- Cropper's `$ready()` can resolve before its own `load` handler, which then sizes the picture over yours: keep
  `initial-fit=""` in `PictureEditor.vue`. Only a real browser shows it. Check: `test/e2e/visual-editor.spec.ts`.
