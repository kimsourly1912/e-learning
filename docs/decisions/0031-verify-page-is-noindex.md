# 0031: The verify page is kept out of search engines

Status: accepted (2026-12-12, M11 part B). The owner decided it.

## Context

`/verify/<id>` is public and shows the learner's full name, the course and the date ([spec](../spec.md#certificates)).
The id is random (22 characters), so nobody can guess a page, but a link that is shared in public (a social post, a
forum) would let a search engine crawl it, and then a full name could be found by searching for it.

## Decision

- The page sends `noindex` twice: `<meta name="robots" content="noindex">` (`useSeoMeta` in `app/pages/verify/[id].vue`)
  and the header `X-Robots-Tag: noindex` (`routeRules` for `/verify/**` in `nuxt.config.ts`). The header also covers
  the "Certificate not found" answer.
- Learners can still share the link. A person who has it sees the page; only crawlers are asked to skip it.
- The page stays server-rendered and cached for a minute like the other public pages ([0023](0023-public-pages-read-through-get-procedures.md)).
- The page does not appear in a sitemap (there is none yet; M14 must leave `/verify/**` out).

## Alternatives

- **Allow indexing.** Gives the learner's name a search result they didn't ask for. Rejected by the owner.
- **`robots.txt` Disallow only.** A disallowed URL can still be listed from links, and the rule doesn't remove a page that
  was already crawled. `noindex` is the standard way to keep a page out.

## Consequences

- `noindex` asks well-behaved crawlers; it is not access control. The verify link is a capability: anyone who has it can
  read the page (spec "Certificates").
- The e2e (`certificate.spec.ts`) checks the header on a found and a not found page, and the meta tag.
