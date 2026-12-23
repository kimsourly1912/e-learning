# Examples

One real file per layer. Copy its shape, not its words. If one stops following the standards, fix it or pick another.

| Layer | File | Why this one |
| --- | --- | --- |
| Contract | [shared/contracts/category.ts](../shared/contracts/category.ts) | One policy each, strict objects, field schemas from `shared/`, `expectedVersion` on update and delete |
| Procedure | [profiles.procedures.ts](../server/features/profiles/profiles.procedures.ts) | One service call each; the user id comes from the session |
| Service | [categories.service.ts](../server/features/courses/categories.service.ts) | One batch with a guard and its audit row; constraint errors become clear 409s; stale or missing is told apart |
| Repository | [profiles.repository.ts](../server/features/profiles/profiles.repository.ts) | Reads run, writes return statements; learner rows by `userId`; the version is in the `where` |
| Rules | [profiles.rules.ts](../server/features/profiles/profiles.rules.ts) | Pure, `now` and randomness come in as inputs, and each odd choice says why |
| Service test | [profiles.service.test.ts](../server/features/profiles/tests/profiles.service.test.ts) | Stale version, two racing saves, and the database constraints hit directly |
| Edit form | [useCourseEditor.ts](../app/features/authoring/composables/useCourseEditor.ts) with [CourseDetailsForm.vue](../app/features/authoring/components/CourseDetailsForm.vue) | One change at a time, a 409 keeps the typed text, a new version only for its own change |
| Page with states | [MyLearningPage.vue](../app/features/me/components/MyLearningPage.vue) | Skeleton, empty, error with retry, half-loaded, signed out |

Not an example yet: [SettingsPage.vue](../app/features/profiles/components/SettingsPage.vue) reloads over what was
typed after a 409 and after its own save.
