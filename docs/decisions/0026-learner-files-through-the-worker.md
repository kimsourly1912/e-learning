# 0026: Learners get lesson PDFs through `document.download`, and lesson images through /files

Status: accepted (2026-12-11, M8).

## Context

Files live in a private R2 bucket (decision 0019). M8 lets learners read document lessons: their inline images and
the optional PDF. The plan says "PDF download goes through the Worker after a session check", and visitors must not
get document content.

## Decision

- **PDF: the oRPC procedure `document.download`** (policy `signedIn`). The service checks the learner may open the
  lesson (published course, or unpublished and already started; authors may preview), finds the PDF key from the
  lesson row (never from the client) and returns the blob as a `File` named `<course-slug>.pdf`.
- **Images: the existing `/files/...` route.** A lesson image is served to a learner only if the image key is
  found in that lesson's saved document text and the learner may open the course (`mayReadCourseFiles`). Otherwise
  the route falls back to the author policy.
- Covers stay public as before.

## Alternatives

- **Signed R2 URLs.** Need R2 API credentials in the Worker and can be shared until they expire.
- **PDFs through /files too.** Works, but the PDF key would have to be sent to the client and the check would be
  split from the lesson's own rules. The procedure keeps the rule in the progress service.

## Consequences

- Every PDF and lesson image read costs one Worker request and a D1 read. Fine at this size.
- Removing an image from a document stops learners from reading it at once.
