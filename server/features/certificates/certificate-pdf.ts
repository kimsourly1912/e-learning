import { PDFDocument, rgb } from "pdf-lib";
import type { PDFFont, PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { encode } from "uqr";

export interface CertificateData {
  certificateId: string;
  fullName: string;
  courseTitle: string;
  /** Issue date as shown on the certificate, e.g. "11 December 2026". */
  issuedOn: string;
}

export interface CertificateFonts {
  regular: ArrayBuffer | Uint8Array;
  bold: ArrayBuffer | Uint8Array;
}

export interface BuildCertificatePdfOptions {
  data: CertificateData;
  fonts: CertificateFonts;
  /** Origin of the public site, e.g. "https://example.com". No trailing slash. */
  siteOrigin: string;
}

// A4 landscape in PDF points (1/72 inch).
const PAGE_WIDTH = 842;
const PAGE_HEIGHT = 595;
const MARGIN = 36;
const INK = rgb(0.12, 0.14, 0.2);
const MUTED = rgb(0.4, 0.42, 0.48);
const ACCENT = rgb(0.13, 0.36, 0.62);

interface VerifyUrlOptions {
  siteOrigin: string;
  certificateId: string;
}

export function verifyUrl(options: VerifyUrlOptions) {
  const { siteOrigin, certificateId } = options;
  return `${siteOrigin}/verify/${encodeURIComponent(certificateId)}`;
}

/**
 * Draws one landscape certificate and returns the PDF bytes.
 * Pure: no I/O, so it runs the same in a Worker and in Node tests.
 */
export async function buildCertificatePdf(options: BuildCertificatePdfOptions) {
  const { data, fonts, siteOrigin } = options;

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`Certificate ${data.certificateId}`);
  pdf.setCreator("E-learning");
  pdf.setProducer("E-learning");
  // Fixed dates keep the output byte-stable for the same certificate row.
  pdf.setCreationDate(new Date(0));
  pdf.setModificationDate(new Date(0));

  // subset: true keeps only the glyphs used, so the PDF stays small.
  const regular = await pdf.embedFont(fonts.regular, { subset: true });
  const bold = await pdf.embedFont(fonts.bold, { subset: true });

  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  page.drawRectangle({
    x: MARGIN,
    y: MARGIN,
    width: PAGE_WIDTH - MARGIN * 2,
    height: PAGE_HEIGHT - MARGIN * 2,
    borderColor: ACCENT,
    borderWidth: 3,
  });
  page.drawRectangle({
    x: MARGIN + 8,
    y: MARGIN + 8,
    width: PAGE_WIDTH - (MARGIN + 8) * 2,
    height: PAGE_HEIGHT - (MARGIN + 8) * 2,
    borderColor: ACCENT,
    borderWidth: 0.75,
  });

  const textMaxWidth = PAGE_WIDTH - 2 * 110;

  drawCentered({ page, text: "Certificate of Completion", font: bold, size: 34, y: 455, color: ACCENT, maxWidth: textMaxWidth });
  drawCentered({ page, text: "This certifies that", font: regular, size: 14, y: 400, color: MUTED, maxWidth: textMaxWidth });
  drawCentered({ page, text: data.fullName, font: bold, size: 32, y: 350, color: INK, maxWidth: textMaxWidth });
  drawCentered({ page, text: "has successfully completed the course", font: regular, size: 14, y: 305, color: MUTED, maxWidth: textMaxWidth });
  drawCentered({ page, text: data.courseTitle, font: bold, size: 22, y: 265, color: INK, maxWidth: textMaxWidth });

  const url = verifyUrl({ siteOrigin, certificateId: data.certificateId });
  const footerX = MARGIN + 40;
  page.drawText(`Issued on ${data.issuedOn}`, { x: footerX, y: 150, size: 12, font: regular, color: INK });
  page.drawText(`Certificate ID: ${data.certificateId}`, { x: footerX, y: 130, size: 10, font: regular, color: MUTED });
  page.drawText(`Verify at ${url}`, { x: footerX, y: 112, size: 9, font: regular, color: MUTED });

  drawQrCode({ page, text: url, x: PAGE_WIDTH - MARGIN - 40 - 110, y: MARGIN + 40, size: 110 });

  return pdf.save();
}

interface DrawCenteredOptions {
  page: PDFPage;
  text: string;
  font: PDFFont;
  size: number;
  y: number;
  color: ReturnType<typeof rgb>;
  maxWidth: number;
}

/** Draws text centered on the page, shrinking the font until it fits maxWidth. */
function drawCentered(options: DrawCenteredOptions) {
  const { page, text, font, color, y, maxWidth } = options;
  let size = options.size;
  const minSize = 10;
  while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) {
    size -= 1;
  }
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: (PAGE_WIDTH - width) / 2, y, size, font, color });
}

interface DrawQrCodeOptions {
  page: PDFPage;
  text: string;
  x: number;
  y: number;
  /** Width and height of the whole code, quiet zone included. */
  size: number;
}

/** Draws the QR matrix from uqr as filled squares. */
function drawQrCode(options: DrawQrCodeOptions) {
  const { page, text, x, y, size } = options;
  // border: 4 is the quiet zone the QR standard asks for; it keeps phone scanners reliable.
  const qr = encode(text, { ecc: "M", border: 4 });
  const cell = size / qr.size;

  page.drawRectangle({ x, y, width: size, height: size, color: rgb(1, 1, 1) });

  for (let row = 0; row < qr.size; row++) {
    const cells = qr.data[row];
    if (!cells) continue;
    for (let col = 0; col < qr.size; col++) {
      if (!cells[col]) continue;
      // PDF y grows upward, matrix rows grow downward.
      page.drawRectangle({
        x: x + col * cell,
        y: y + size - (row + 1) * cell,
        width: cell,
        height: cell,
        color: rgb(0, 0, 0),
      });
    }
  }
}
