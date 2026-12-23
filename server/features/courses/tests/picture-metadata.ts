import { pictureBytes } from "./pictures";

// Pictures full of hidden data for tests (decision 0077), built part by part around the tiny real pictures.

/** Every hidden part of the fixtures holds one of these texts. */
export const HIDDEN = ["GPS-11.5564N", "CAMERA-X100", "XMP-OWNER", "IPTC-BYLINE", "COMMENT-HOME", "TRAILER-GPS", "THUMBNAIL"] as const;
export const ICC = "ICC-PROFILE-DATA";

const ascii = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
export const concat = (...parts: (string | Uint8Array | number[])[]) =>
  new Uint8Array(parts.flatMap((part) => [...(typeof part === "string" ? ascii(part) : part)]));

/** The bytes as text, one character a byte, to search for a marker. */
export const textOf = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
export const hiddenIn = (bytes: Uint8Array) => HIDDEN.filter((text) => textOf(bytes).includes(text));

const uint = (options: { value: number; size: number; littleEndian: boolean }) => {
  const { value, size, littleEndian } = options;
  const bytes = Array.from({ length: size }, (_, index) => (value >>> (8 * index)) & 0xFF);
  return littleEndian ? bytes : bytes.reverse();
};

/** A TIFF block: the camera, the orientation and a GPS directory, with their texts after them. */
export function exifBlock(options: { orientation?: number; littleEndian?: boolean } = {}) {
  const { orientation = 6, littleEndian = false } = options;
  const short = (value: number) => uint({ value, size: 2, littleEndian });
  const long = (value: number) => uint({ value, size: 4, littleEndian });
  const [gps, camera] = HIDDEN;
  // The first directory is at 8 with 3 entries (42 bytes), the GPS one at 50 with 1 (18 bytes), the texts at 68.
  return concat(
    littleEndian ? "II" : "MM", short(42), long(8),
    short(3),
    short(0x0110), short(2), long(camera.length), long(68),
    short(0x0112), short(3), long(1), short(orientation), short(0),
    short(0x8825), short(4), long(1), long(50),
    long(0),
    short(1), short(0x0001), short(2), long(gps.length), long(68 + camera.length), long(0),
    camera, gps,
  );
}

export const jpegSegment = (marker: number, data: Uint8Array) => {
  return concat([0xFF, marker], uint({ value: data.length + 2, size: 2, littleEndian: false }), data);
};

export const ADOBE = concat("Adobe", [0, 100, 0, 0, 0, 0, 0]);

/** The tiny JPEG's own parts: its JFIF segment, and everything from its tables to its end. */
const JPEG = pictureBytes({ type: "jpg" });
export const JPEG_IMAGE = JPEG.slice(20);

export function dirtyJpeg(options: { orientation?: number; littleEndian?: boolean } = {}) {
  return concat(
    [0xFF, 0xD8],
    // JFIF with a 1 x 3 thumbnail (9 bytes of colour), then JFIF's extension with another.
    jpegSegment(0xE0, concat("JFIF\0", [1, 1, 0, 0, 1, 0, 1, 1, 3], "THUMBNAIL")),
    jpegSegment(0xE0, concat("JFXX\0", [0x10], "THUMBNAIL")),
    jpegSegment(0xE1, concat("Exif\0\0", exifBlock(options), "THUMBNAIL")),
    jpegSegment(0xE1, concat("http://ns.adobe.com/xap/1.0/\0", "XMP-OWNER")),
    jpegSegment(0xE2, concat("ICC_PROFILE\0", [1, 1], ICC)),
    jpegSegment(0xE2, concat("MPF\0", "TRAILER-GPS")),
    jpegSegment(0xED, concat("Photoshop 3.0\0", "IPTC-BYLINE")),
    jpegSegment(0xEE, concat(ADOBE, "CAMERA-X100")),
    jpegSegment(0xFE, concat("COMMENT-HOME")),
    JPEG_IMAGE,
    // A phone's second picture or video, after the end.
    JPEG, "TRAILER-GPS",
  );
}

function crc32(bytes: Uint8Array) {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

export const pngChunk = (type: string, data: Uint8Array) => {
  const body = concat(type, data);
  return concat(
    uint({ value: data.length, size: 4, littleEndian: false }),
    body,
    uint({ value: crc32(body), size: 4, littleEndian: false }),
  );
};

export const PNG_ICC = pngChunk("iCCP", concat("p\0\0", ICC));

export function dirtyPng(options: { orientation?: number; littleEndian?: boolean } = {}) {
  const png = pictureBytes();
  return concat(
    png.slice(0, 33), PNG_ICC,
    pngChunk("tEXt", concat("Author\0", "XMP-OWNER")),
    pngChunk("zTXt", concat("Comment\0\0", "COMMENT-HOME")),
    pngChunk("iTXt", concat("XML:com.adobe.xmp\0\0\0\0\0", "XMP-OWNER")),
    pngChunk("eXIf", exifBlock(options)),
    pngChunk("tIME", new Uint8Array([7, 234, 12, 23, 1, 2, 3])),
    pngChunk("caBX", concat("CAMERA-X100")),
    png.slice(33), "TRAILER-GPS",
  );
}

export const webpChunk = (type: string, data: Uint8Array) => {
  return concat(type, uint({ value: data.length, size: 4, littleEndian: true }), data, data.length % 2 ? [0] : []);
};

export function webpFile(...chunks: Uint8Array[]) {
  const body = concat("WEBP", ...chunks);
  return concat("RIFF", uint({ value: body.length, size: 4, littleEndian: true }), body);
}

/** The image chunk of the tiny lossy or lossless WebP. */
export const webpImage = (type: "webp" | "webp-lossless") => pictureBytes({ type }).slice(12);
/** VP8X for 3 x 2 pixels. Flags: 0x20 ICC, 0x08 EXIF, 0x04 XMP. */
export const webpHeader = (flags: number) => webpChunk("VP8X", new Uint8Array([flags, 0, 0, 0, 2, 0, 0, 1, 0, 0]));
export const WEBP_ICC = webpChunk("ICCP", concat(ICC, "!"));

export function dirtyWebp(type: "webp" | "webp-lossless" = "webp") {
  return concat(
    webpFile(
      webpHeader(0x2C), WEBP_ICC, webpImage(type),
      webpChunk("EXIF", exifBlock()), webpChunk("XMP ", concat("XMP-OWNER")), webpChunk("ABCD", concat("CAMERA-X100")),
    ),
    "TRAILER-GPS",
  );
}

export const DIRTY = { png: dirtyPng, jpg: dirtyJpeg, webp: dirtyWebp };
