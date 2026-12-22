# 0019: Author uploads go through oRPC, are checked by their bytes and served by the Worker

Status: accepted (2026-12-11, M4).

## Context

M4 adds three kinds of uploads: course covers, lesson PDFs and images inside document lessons. R2 buckets are
private and lesson PDFs are for signed-in learners only ([security.md](../security.md#files)). Covers of published
courses become public in M6.

## Decision

- **Upload:** through oRPC procedures (`course.uploadCover`, `lesson.uploadPdf`, `lesson.uploadImage`), which take
  a `File` (oRPC sends it as multipart). The usual author policy, version check and audit event apply. The contract
  limits size and claimed type (images 2 MB, PDFs 10 MB) for early messages; the service then checks the first bytes
  (PNG, JPEG or WebP signatures; `%PDF-`) and refuses anything else with 400 `FILE_TYPE_NOT_ALLOWED`. SVG is never
  allowed, because it can carry scripts.
- **Store:** the file goes to R2 first under a fresh key (`covers/<courseId>/<uuid>.<ext>`,
  `lesson-pdfs/<lessonId>/...`, `lesson-images/<lessonId>/...`), then one batch points the row at it, writes the
  audit event and queues the replaced file's deletion through the outbox. If the batch fails, the new file is
  deleted again. Files go through a `FileStore` passed in the RPC context (R2 in the Worker, memory in tests).
- **Serve:** `GET /files/<folder>/<ownerId>/<file>` (`server/routes/files/`) checks access, then serves only the file
  the row points at now (images: any upload of that document lesson), with the content type taken from the checked
  extension and the global `nosniff` and `default-src 'none'` headers. In M4 only the author may read; M6 and M8
  open covers and lesson files to learners.

## Alternatives

- **Presigned R2 URLs for direct upload:** no Worker memory used, but needs R2 API credentials as secrets and a
  second step to confirm the upload; files are at most 10 MB and only the author uploads.
- **Public R2 bucket or custom domain for covers:** simpler serving, but draft covers would be public and PDFs need
  a check anyway.
- **Trust the browser's content type:** a renamed HTML or SVG file could be served as an image.

## Consequences

- The Worker reads each upload into memory (at most 10 MB, well inside the 128 MB limit).
- oRPC reads and parses the whole body before the policy runs, so the RPC route (`server/routes/rpc/[...].ts`,
  `server/utils/request-body.ts`) checks first: a multipart upload from anyone but an author is refused with 401 or
  403 before its body is read, and every body is capped (JSON 2 MiB, uploads 10 MiB plus 512 KiB) by its declared
  length and again while it is read, with 413 `PAYLOAD_TOO_LARGE`.
- File names change with every upload, so served files may be cached privately for an hour.
- Added by [0076](0076-pictures-made-small-in-the-browser.md): a picture's pixels are limited too, and its file name carries its width and height.
