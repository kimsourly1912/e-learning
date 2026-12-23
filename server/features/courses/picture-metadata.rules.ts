import type { PictureExtension } from "./files.rules";

// Removes hidden data from a picture (decision 0077): GPS, camera, owner name, dates, comments and thumbnails. Pure, and
// nothing is decoded: each format is a list of parts, and only the parts a browser needs to draw the picture are copied.
// Lists say what stays, so a part nobody thought of goes. Whatever follows the picture's end goes too (a phone can put
// a second photo or a video there, with its own GPS).

export interface StripPictureMetadataOptions {
  bytes: Uint8Array;
  kind: PictureExtension;
}

/** New bytes with the same image data, or null when the file can't be walked to its end (a bad length, a cut file). */
export function stripPictureMetadata(options: StripPictureMetadataOptions): Uint8Array<ArrayBuffer> | null {
  const { bytes, kind } = options;
  if (kind === "jpg") return stripJpeg(bytes);
  return kind === "png" ? stripPng(bytes) : stripWebp(bytes);
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const ascii = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
const textAt = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
const startsWithText = (bytes: Uint8Array, text: string) => ascii(text).every((byte, index) => bytes[index] === byte);

function join(parts: Uint8Array[]) {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.byteLength;
  }
  return joined;
}

// EXIF is a TIFF block, in a JPEG's APP1 segment and in a PNG's eXIf chunk. Browsers turn both kinds by its orientation.

const ORIENTATION_TAG = 0x0112;

/** The orientation (2 to 8) in a TIFF block; null for 1, none, or a block that can't be read. */
function tiffOrientation(tiff: Uint8Array) {
  if (tiff.byteLength < 8) return null;
  const view = viewOf(tiff);
  const littleEndian = startsWithText(tiff, "II");
  const directory = view.getUint32(4, littleEndian);
  if (directory + 2 > tiff.byteLength) return null;
  const entries = view.getUint16(directory, littleEndian);
  for (let at = directory + 2, left = entries; left > 0 && at + 12 <= tiff.byteLength; at += 12, left -= 1) {
    if (view.getUint16(at, littleEndian) !== ORIENTATION_TAG) continue;
    const orientation = view.getUint16(at + 8, littleEndian);
    return orientation >= 2 && orientation <= 8 ? orientation : null;
  }
  return null;
}

/** A TIFF block that holds the orientation and nothing else: a header and one directory with one entry. */
function orientationTiff(orientation: number) {
  return new Uint8Array([0x4D, 0x4D, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
}

// JPEG: FF D8, then segments (FF, marker, length, data), each scan's image data after its SOS segment, and FF D9.

const SOI = 0xD8;
const EOI = 0xD9;
const SOS = 0xDA;
const APP0 = 0xE0;
const APP1 = 0xE1;
const APP2 = 0xE2;
const APP14 = 0xEE;
const EXIF_NAME = "Exif\0\0";

/** Markers with no length: TEM and RST0 to RST7. */
const standsAlone = (marker: number) => marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7);
/** Frame headers, tables and restart intervals: SOF0 to SOF15 with DHT and DAC between them, SOS, DQT, DNL, DRI, DHP, EXP. */
const isImageSegment = (marker: number) => (marker >= 0xC0 && marker <= 0xCF) || (marker >= SOS && marker <= 0xDF);

function jpegSegment(options: { marker: number; data: Uint8Array }) {
  const { marker, data } = options;
  const length = data.byteLength + 2;
  return join([new Uint8Array([0xFF, marker, length >> 8, length & 0xFF]), data]);
}

/** What stays of a segment, or null. */
function cleanJpegSegment(options: { marker: number; data: Uint8Array }) {
  const { marker, data } = options;
  if (isImageSegment(marker)) return jpegSegment({ marker, data });
  // JFIF's fixed fields, with a thumbnail of 0 x 0.
  if (marker === APP0 && startsWithText(data, "JFIF\0") && data.byteLength >= 14) {
    return jpegSegment({ marker: APP0, data: new Uint8Array([...data.subarray(0, 12), 0, 0]) });
  }
  if (marker === APP1 && startsWithText(data, EXIF_NAME)) {
    const orientation = tiffOrientation(data.subarray(EXIF_NAME.length));
    return orientation === null ? null : jpegSegment({ marker: APP1, data: join([ascii(EXIF_NAME), orientationTiff(orientation)]) });
  }
  if (marker === APP2 && startsWithText(data, "ICC_PROFILE\0")) return jpegSegment({ marker: APP2, data });
  // Adobe's fixed fields say how the colours are stored. Without them a CMYK or RGB JPEG is drawn in wrong colours.
  if (marker === APP14 && startsWithText(data, "Adobe") && data.byteLength >= 12) return jpegSegment({ marker: APP14, data: data.subarray(0, 12) });
  return null;
}

/** Where a scan's image data ends: at the first marker that isn't a stuffed FF 00, a restart marker or a fill byte. */
function scanEnd(options: { bytes: Uint8Array; start: number }) {
  const { bytes, start } = options;
  for (let at = bytes.indexOf(0xFF, start); at !== -1 && at + 1 < bytes.byteLength; at = bytes.indexOf(0xFF, at + 1)) {
    const next = bytes[at + 1]!;
    if (next !== 0x00 && next !== 0xFF && !standsAlone(next)) return at;
  }
  return null;
}

function stripJpeg(bytes: Uint8Array) {
  const view = viewOf(bytes);
  const kept: Uint8Array[] = [new Uint8Array([0xFF, SOI])];
  let hasScan = false;
  let at = 2;
  while (at + 2 <= bytes.byteLength) {
    if (bytes[at] !== 0xFF) return null;
    const marker = bytes[at + 1]!;
    // Before a marker, FF may be repeated.
    if (marker === 0xFF) {
      at += 1;
      continue;
    }
    if (marker === EOI) return hasScan ? join([...kept, new Uint8Array([0xFF, EOI])]) : null;
    if (standsAlone(marker)) {
      at += 2;
      continue;
    }
    if (marker === 0x00 || marker === SOI || at + 4 > bytes.byteLength) return null;
    const end = at + 2 + view.getUint16(at + 2);
    if (end < at + 4 || end > bytes.byteLength) return null;
    const segment = cleanJpegSegment({ marker, data: bytes.subarray(at + 4, end) });
    if (segment) kept.push(segment);
    at = end;
    if (marker !== SOS) continue;
    const next = scanEnd({ bytes, start: end });
    if (next === null) return null;
    kept.push(bytes.subarray(end, next));
    hasScan = true;
    at = next;
  }
  return null;
}

// PNG: 8 bytes of signature, then chunks (length, type, data, checksum) up to IEND.

const PNG_SIGNATURE_BYTES = 8;
/** The image, its transparency, colours, pixel density and animation. */
const PNG_CHUNKS = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "bKGD", "sBIT", "pHYs",
  "iCCP", "sRGB", "gAMA", "cHRM", "cICP", "mDCV", "cLLI",
  "acTL", "fcTL", "fdAT",
]);

/** The checksum of a PNG chunk's type and data. */
function crc32(bytes: Uint8Array) {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** An eXIf chunk that holds the orientation and nothing else. */
function orientationChunk(orientation: number) {
  const tiff = orientationTiff(orientation);
  const chunk = join([new Uint8Array(4), ascii("eXIf"), tiff, new Uint8Array(4)]);
  const view = viewOf(chunk);
  view.setUint32(0, tiff.byteLength);
  view.setUint32(8 + tiff.byteLength, crc32(chunk.subarray(4, 8 + tiff.byteLength)));
  return chunk;
}

function stripPng(bytes: Uint8Array) {
  const view = viewOf(bytes);
  const kept = [bytes.subarray(0, PNG_SIGNATURE_BYTES)];
  let hasImage = false;
  let at = PNG_SIGNATURE_BYTES;
  while (at + 12 <= bytes.byteLength) {
    const end = at + 12 + view.getUint32(at);
    if (end > bytes.byteLength) return null;
    const type = textAt(bytes, at + 4);
    if (PNG_CHUNKS.has(type)) kept.push(bytes.subarray(at, end));
    const orientation = type === "eXIf" ? tiffOrientation(bytes.subarray(at + 8, end - 4)) : null;
    if (orientation !== null) kept.push(orientationChunk(orientation));
    if (type === "IDAT") hasImage = true;
    if (type === "IEND") return hasImage ? join(kept) : null;
    at = end;
  }
  return null;
}

// WebP: "RIFF", the size of the rest, "WEBP", then chunks (type, length, data, a zero after an odd length).

const WEBP_HEADER_BYTES = 12;
const WEBP_IMAGE_CHUNKS = new Set(["VP8 ", "VP8L", "ANMF"]);
const WEBP_CHUNKS = new Set([...WEBP_IMAGE_CHUNKS, "VP8X", "ALPH", "ANIM", "ICCP"]);
/** VP8X's first byte says which chunks the file has. */
const WEBP_EXIF_AND_XMP_FLAGS = 0x08 | 0x04;

function stripWebp(bytes: Uint8Array) {
  if (bytes.byteLength < WEBP_HEADER_BYTES) return null;
  const view = viewOf(bytes);
  const fileEnd = 8 + view.getUint32(4, true);
  if (fileEnd > bytes.byteLength) return null;
  const kept = [bytes.subarray(0, WEBP_HEADER_BYTES)];
  let hasImage = false;
  let at = WEBP_HEADER_BYTES;
  while (at < fileEnd) {
    if (at + 8 > fileEnd) return null;
    const type = textAt(bytes, at);
    const length = view.getUint32(at + 4, true);
    const end = at + 8 + length + (length % 2);
    if (end > fileEnd) return null;
    if (WEBP_CHUNKS.has(type)) {
      // A copy: the caller's bytes stay as they are.
      const chunk = bytes.slice(at, end);
      if (type === "VP8X" && length > 0) chunk[8]! &= ~WEBP_EXIF_AND_XMP_FLAGS;
      kept.push(chunk);
    }
    if (WEBP_IMAGE_CHUNKS.has(type)) hasImage = true;
    at = end;
  }
  if (!hasImage) return null;
  const stripped = join(kept);
  viewOf(stripped).setUint32(4, stripped.byteLength - 8, true);
  return stripped;
}
