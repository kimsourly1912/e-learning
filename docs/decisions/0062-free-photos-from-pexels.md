# 0062: Free photos from Pexels, searched and copied by the server

Status: accepted (2026-12-21, owner's choice).

## Context

The owner wants free outside pictures in the image box ([0061](0061-pictures-from-a-file-or-a-link.md)), as Notion has.
A lesson only shows its own uploads, and the page CSP allows no other site's pictures.

## Decision

- **Pexels.** Its license lets us download and use a photo; Unsplash asks for hotlinking, GIPHY has GIFs, and most
  Openverse pictures need a visible credit.
- **`lesson.searchPhotos`** (author only) asks Pexels with the key `NUXT_PEXELS_API_KEY`, a Worker secret. The key goes
  to `api.pexels.com` only, no redirect is followed, and the answer is checked (`photo-search.service.ts`). Without a
  key the tab says photo search isn't set up; nothing else changes.
- **Previews come through the server** as data: URLs, 12 a page, so the CSP stays as it is and Pexels sees no browser.
- **Adding a photo is `addImageFromLink`** with its 1880-pixel version: same checks, same 2 MB limit.
- **Credit:** the tab links to Pexels and to each photo's page (their API guidelines ask for the link). The image's
  title in the lesson is "Photo by ... on Pexels", which a learner's browser shows on hover.
- Pexels' description is the image's description.

## Consequences

- Pexels allows 200 requests an hour and 20,000 a month for the whole site, so it searches on Enter, not while typing.
  Past the limit the author is told to wait or upload.
- Read on 2026-12-21: pexels.com/api/documentation, /license and /terms-of-service. They forbid bulk copying and
  rebuilding Pexels' own service: keep this a search for one lesson's picture.
