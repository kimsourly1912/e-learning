# 0076. Pictures are made small in the browser, and the server limits their pixels

Accepted on 2026-12-22 (owner's choices in the picture plan). Adds to [0019](0019-author-uploads-checked-by-bytes-in-private-r2.md),
[0061](0061-pictures-from-a-file-or-a-link.md) and [0063](0063-image-card-size-and-no-description-field.md). Three pull
requests build it: the editor for covers, the size checks on the server, then lesson pictures.

## Context

- A cover can't be cropped, and a photo just under 2 MB goes to every reader as it is, with its hidden data (a phone
  photo holds the place it was taken).
- The server knew a picture by its first bytes and its file size. A 2 MB PNG can hold hundreds of millions of pixels and
  freeze a phone, and anyone can call the API without our browser code.
- A lesson picture had no width and height on the page, so the text jumped when it loaded.

## Decision

The owner's choices for the whole plan:

- **The browser redraws every picture before it is sent**, which makes it small, turns it upright and drops its hidden
  data. R2 stores the result, and readers download exactly that file.
- **One stored size.** A cover is at most 1280 x 720. A lesson picture is at most 1,600 pixels wide, or up to 2,400 when a
  PNG or WebP stays exact under 400 KB (screenshots with text).
- **WebP**, except in Safari, which can't write it: there a JPEG, or a PNG for a small or see-through picture.
- **The editor** opens for a cover and for one chosen file. Pasted, dropped, linked and Pexels pictures go straight in.
  It can crop, move, zoom, rotate and pick a shape, nothing else. It uses Cropper.js. The original isn't kept.

The server's part:

- **A pixel limit:** at most 12,000 on a side and 50 million in all, else 400 `IMAGE_TOO_MANY_PIXELS`, at every way in:
  covers, lesson uploads, links (Pexels too) and course files, where it is the existing `IMAGE_INVALID` problem.
  `readPicture` (`files.rules.ts`) reads the header with `image-dimensions` and decodes nothing. `sniffImage` stays the
  first check, because the package also knows GIF, AVIF and HEIC. A header that can't be read is refused like a wrong type.
- **A JPEG is checked twice.** A crafted file can lead the package past the header a browser uses: it read 10 x 10 where
  Chromium drew 3000 x 2000. So every frame header in the file must be within the limit.
- **The name carries the size:** `<uuid>-<width>x<height>.<ext>`, with its shape in `shared/pictures.ts`. The page reads it
  and keeps the picture's place. No column and no migration; names without a size keep working and render as before.
- **Course files get advice, not a check:** WebP, at most 1,600 pixels wide, under 300 KB, no location data. A check that
  makes a passing file fail needs a new version ([0052](0052-public-lesson-format-v1.md)). The pixel limit is the one
  exception: a security limit that no real picture under 2 MB should reach.

## Alternatives

- **Cloudflare Images:** cleans pictures from every way in and makes a size for each screen. It is a second product, with
  5,000 free a month. The owner said no.
- **A WebP encoder for Safari:** over 110 KB more to load, and the page CSP would have to allow WebAssembly.
- **A small second copy for course cards:** two files to store, swap and delete for every cover.
- **Width and height columns:** a cover has a row, but a lesson picture lives only in the lesson's text.

## Consequences

- Pictures of a course file (.zip, JSON or API key) never pass a browser, so they are stored as they come, hidden data
  included. Decide again before author applications open ([open questions](../open-questions.md)).
- A phone downloads the same file as a desktop.
- A moving picture becomes a still one.
- The size in a name is the one before a photo is turned upright. The browser redraws upright, but a course file photo
  with a rotation mark can keep the wrong place until it loads. If it is also narrower than the text, it is shown at the
  wrong width after that too, unless it has a width in percent.
- Pictures already stored stay as they are.
