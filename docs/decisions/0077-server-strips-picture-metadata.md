# 0077. The server removes hidden data from every picture it stores

Accepted on 2026-12-23 (owner's choice: "Go with your picks"). Changes one consequence of
[0076](0076-pictures-made-small-in-the-browser.md): course file pictures are no longer stored as they come. Adds to
[0019](0019-author-uploads-checked-by-bytes-in-private-r2.md) and [0061](0061-pictures-from-a-file-or-a-link.md).

## Context

- A phone photo holds the place and time it was taken, the camera and often the owner's name. Readers can download the
  stored file.
- The browser redraws the pictures an author uploads, which drops this data. A course file (.zip, JSON, API key, device
  upload), a picture from a link and a direct call to the upload procedure never pass our browser code.
- Other authors can apply once M28 is done, so advice in the docs is no longer enough.

## Decision

- **`stripPictureMetadata` (`picture-metadata.rules.ts`) copies only what a browser needs to draw the picture.** Nothing
  is decoded, so the image data stays the same byte for byte. Each format has a list of what stays, not of what goes, so
  an unknown part is dropped too.
  - JPEG: tables, frames and scans, JFIF without its thumbnail, the ICC profile, and Adobe's APP14 cut to its 12 fixed
    bytes. An EXIF orientation of 2 to 8 is written back alone, so a phone photo stays upright.
  - PNG: image, transparency, colour, density and animation chunks. An `eXIf` orientation of 2 to 8 is written back alone,
    because Chromium turns a PNG by it (owner's choice, Dec 23).
  - WebP: image, alpha, animation and ICC chunks, with the flags in VP8X and the RIFF size fixed.
- **APP14 stays because it says how the colours are stored.** Without it a CMYK or RGB JPEG is drawn in wrong colours
  (seen in Chromium: red became blue).
- **Bytes after the picture's end go.** A phone can put a second photo or a short video there, with its own GPS.
- **It runs right before `files.put`,** in `withStoredFile` (covers, lesson pictures, pictures from a link) and in
  `putUploads` (import, replace and update from a course file), so no caller can skip it.
- **A file that can't be walked to its end is refused** by `readPicture`, with the error each way in already has:
  `FILE_TYPE_NOT_ALLOWED`, `IMAGE_LINK_NOT_IMAGE`, or the `IMAGE_INVALID` problem, which the public check also reports.
  This makes a cut picture that passed `course/v1` fail. Like the pixel limit in 0076, it is a security exception to
  [0052](0052-public-lesson-format-v1.md)'s rule that a new check needs a new version.
- Size limits count the bytes as they were received.
- **No dependency.** The rule is a little over 200 lines with no decoding. EXIF libraries mostly read data, or handle one format
  only, and we would still need our own refusal of cut files and our own list of what stays.

## Alternatives

- **Leave it and advise authors:** one forgotten photo publishes a home address.
- **Decode and encode again in the Worker:** Workers have no sharp, a WebAssembly codec costs CPU time and size, and
  encoding again loses quality.
- **Cloudflare Images:** a second product with its own limits. The owner said no in 0076.

## Consequences

- Pictures already stored stay as they are.
- A PDF keeps its own hidden data (author, dates): out of scope.
- An HDR phone photo keeps its normal picture and loses the extra brightness layer, which is stored after the end.
- Copyright and author text inside a picture goes too. A credit belongs in the lesson's text.
- A WebP loses its rotation mark. Chromium ignores that mark, so the picture looks the same there.
- Text drawn in the picture, and what the photo shows, stay.
