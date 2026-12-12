import { cambodiaLocalDate } from "#server/utils/time";

// Pure rules of the certificates feature.

/** The R2 key of a certificate's cached PDF (data-model.md "certificates"). No column holds it. */
export function pdfCacheKey(certificateId: string) {
  return `certificates/${certificateId}.pdf`;
}

/** The folder of the cached PDFs, for listing. */
export const PDF_CACHE_PREFIX = "certificates/";

const PDF_CACHE_KEY = /^certificates\/([0-9A-Za-z]{1,64})\.pdf$/;

/** The certificate id a cache key names, or null for a key this feature never writes. */
export function certificateIdFromCacheKey(key: string) {
  return PDF_CACHE_KEY.exec(key)?.[1] ?? null;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** The issue date as printed on the PDF, in Cambodia time: "11 December 2026". */
export function issuedOnLabel(issuedAt: number) {
  const [year, month, day] = cambodiaLocalDate(issuedAt).split("-").map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

/** The PDF download's file name. It holds the certificate id only, never the name or the course. */
export function pdfFileName(certificateId: string) {
  return `certificate-${certificateId}.pdf`;
}
