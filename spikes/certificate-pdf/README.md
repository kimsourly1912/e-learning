# Certificate PDF spike

A standalone Worker that proves a certificate PDF can be built inside a Worker (M1). It is not part of the app;
M11 moves `src/certificate.ts` into `server/features/certificates/` and deletes this folder.

Results and measurements: [decision 0009](../../docs/decisions/0009-certificate-pdf-with-pdf-lib.md).

## Run it

```sh
pnpm --filter certificate-pdf-spike dev        # http://localhost:8787/certificate.pdf
pnpm test:spike                                # output starts with %PDF
pnpm --filter certificate-pdf-spike measure:bundle
```

## Deploy once (owner)

```sh
pnpm --filter certificate-pdf-spike exec wrangler login
pnpm --filter certificate-pdf-spike run deploy
```

Then follow "Owner step" in decision 0009 to record the CPU time, and delete the Worker afterwards.

## What it draws

Landscape A4: title, full name, course title, issue date, certificate id and a QR code (uqr matrix drawn as
squares) linking to `<SITE_ORIGIN>/verify/<id>`. `SITE_ORIGIN` is set in `wrangler.jsonc`. The font is Lora
(SIL Open Font License 1.1), embedded as a subset.
