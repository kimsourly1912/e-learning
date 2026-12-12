# 0009: Certificate PDF with pdf-lib, proven by the M1 spike

Status: accepted (2026-12-11). Deployed CPU time measured on workers.dev: 189 ms for one request.

## Context

[0003](0003-certificate-pdf-in-worker.md) picked pdf-lib in the Worker but said it was untested on Workers.
pdf-lib's last release was May 2022, so [plan.md](../plan.md#m1-project-setup-ci-agent-docs-and-certificate-pdf-test)
asked for a spike before anything depends on it.

## Decision

Use `pdf-lib` 1.17.1 with `@pdf-lib/fontkit` 1.1.1 (font subsetting on) and `uqr` 0.1.3 for the QR matrix.
The font is Lora (OFL-1.1) from `@expo-google-fonts/lora`, bundled as binary data by Wrangler.

The spike is in `spikes/certificate-pdf/`: a standalone Worker that serves `GET /certificate.pdf`.

## What was measured

| Check | Result | How |
| --- | --- | --- |
| Runs in the Workers runtime | Yes | `wrangler dev` (local workerd), `GET /certificate.pdf` returns 200 `application/pdf` |
| Output starts with `%PDF` | Yes (`%PDF-1.7`) | Vitest test in the spike, and the bytes from workerd |
| Opens in a PDF reader | Yes | Rendered with poppler `pdftoppm`; layout looks right (landscape A4, name, course, date, id, QR) |
| QR decodes to the verify URL | Yes: `https://elearning.example.com/verify/7GqLx2VbN9pRtY4kWm3sZa` | Rendered page decoded with `jsqr`; the owner's phone also scanned it. The link doesn't open: `elearning.example.com` is a placeholder and there is no verify page before M11 |
| PDF size | 13 KB | Two subset fonts, one page |
| Bundle size (minified) | 1,648 KiB, **685 KiB gzip** | `wrangler deploy --dry-run --minify` |
| Bundle size (not minified) | 2,511 KiB, 772 KiB gzip | `wrangler deploy --dry-run` |
| Time per PDF, Node 22 on the build machine | median 28 ms, first call 92 ms (warm-up) | 30 runs in Vitest |
| Request time, local workerd | 34 to 45 ms per request | `curl`, 5 runs |
| **CPU time per PDF, deployed** | **189 ms CPU, 212 ms wall** (one request, likely the first) | Workers Logs on the owner's workers.dev deploy (Workers Paid) |

The Workers size limits are 3 MB gzip on Free and 10 MB on Paid, so the PDF code fits with room left for the app.
Most of the bundle is fontkit (font parsing and subsetting), not pdf-lib.

The deployed request used 189 ms of CPU, far above the Free plan's 10 ms per request and far below Paid's 30 s
default. Certificate downloads need Workers Paid ([0002](0002-workers-paid-plan.md)). It is one sample and probably
a cold start (font parsing, first run of the code), so a warm request is likely cheaper; even so, a warm request
would also have to be under 10 ms to fit Free, and local warm runs took about 28 ms. The R2 cache (M11) means each
certificate is built once, so this cost is paid once per certificate.

### Owner step: measure CPU on a deployed copy

```sh
pnpm --filter certificate-pdf-spike exec wrangler login
pnpm --filter certificate-pdf-spike run deploy
curl -o cert.pdf https://elearning-certificate-pdf-spike.<your-subdomain>.workers.dev/certificate.pdf
```

Open the PDF, scan the QR with a phone, then in the Cloudflare dashboard open the Worker's Logs (observability is
on) and read the CPU time of a few requests. Done on 2026-12-11 (result above). The owner has since deleted the
deployed spike Worker.

## Alternatives

- `@cantoo/pdf-lib` (maintained fork): first fallback if pdf-lib breaks or needs a fix. Same API.
- Cloudflare Browser Run (HTML to PDF): last fallback; costs browser time and adds a binding.

## Consequences

- The site domain is now decided: `learn.angder.app` in production, `staging.learn.angder.app` on staging
  ([architecture.md](../architecture.md#environments-and-domains)). The spike's `SITE_ORIGIN` now points at production;
  the measurements above were taken with the old placeholder and are unchanged. M11 builds the verify URL from the
  app's `siteUrl` runtime config, so each environment's QR codes link to its own site.
- M11 reuses `buildCertificatePdf` from the spike, moved into `server/features/certificates/certificate-pdf.ts` (done in M11: the spike folder is deleted, its tests moved with it, and the two Lora files live in `server/assets/fonts/`, bundled by Nitro and read through `useStorage("assets:server")`).
- The layout is drawn in code. Text shrinks to fit for long names and titles.
- Lora covers Latin text only. A name with characters outside the font (for example Khmer) can't be drawn.
  M11 must refuse or handle such names; this is in [open-questions.md](../open-questions.md).
- pdf-lib is unmaintained. If a security issue appears, switch to `@cantoo/pdf-lib`.
