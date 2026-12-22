# 0061: Pictures come from a file or a link, through a box in the text

Status: accepted (2026-12-21).

## Context

The editor opened the file window at once, showed nothing while a picture was sent, put it wherever the cursor was by
then, and drew a form under every picture. The owner asked for Notion's way: a box in the text, with upload, a link and
free picture libraries. A lesson may only show its own uploads ([0046](0046-markdown-document-lessons.md)).

## Decision

- **A box holds the place.** A new picture is an `imageUpload` node: pick, uploading, failed with Try again, then the
  image takes its place. Pasted and dropped files get one box each. The box exists only in the editor: a save leaves it
  out. A table cell holds one line, so there the file window opens as before.
- **A link is copied, not shown from the other site.** `lesson.addImageFromLink` (author only) reads the picture on the
  server and stores it like an upload. The page CSP and the lesson allowlist don't change, a learner's browser never
  calls the other site, and the lesson keeps its picture when that site drops it.
- **The server opens only public https addresses** (`image-link.rules.ts`): no port, login, IP address or local name,
  checked again at each of at most 3 redirects. It waits 10 seconds, stops at 2 MB, knows the picture by its bytes
  (PNG, JPEG, WebP) and tells the author only which of four things went wrong.
- **The description** comes from the file's name ([0063](0063-image-card-size-and-no-description-field.md)).

## Alternatives

- **Show the picture from its own address:** needs an open `img-src`, tells other sites who reads a lesson, and breaks
  when the picture moves.
- **Let the browser fetch the link:** most sites refuse it (CORS), and `connect-src` would have to open.

## Consequences

- A name that resolves to a private address is not caught by the rules. The Worker's `fetch` leaves from Cloudflare's
  network, which has no route to a private network of ours; check this again if the Worker ever gets one (VPC binding).
- The author is responsible for the right to use a linked picture; the form says so.
- Free picture libraries: Pexels ([0062](0062-free-photos-from-pexels.md)).
- Added by [0076](0076-pictures-made-small-in-the-browser.md): a linked picture has the pixel limit of an upload, and the browser will redraw the server's copy.
