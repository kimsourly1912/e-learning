// Tiny real pictures for tests (3 x 2, any browser opens them). The server reads a picture's header, so a file that only
// starts like a PNG isn't enough. Another `width` and `height` is written into the header, the pixels stay as they are:
// what a file that claims too many pixels looks like.

const TINY = {
  "png": "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR42mOUqzjBwMDAwMDAxAADABguAWKHlj6/AAAAAElFTkSuQmCC",
  "jpg": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDACgcHiMeGSgjISMtKygwPGRBPDc3PHtYXUlkkYCZlo+AjIqgtObDoKrarYqMyP/L2u71////m8H////6/+b9//j/2wBDASstLTw1PHZBQXb4pYyl+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj/wAARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJAFCv/Z",
  "webp": "UklGRjIAAABXRUJQVlA4ICYAAACwAQCdASoDAAIAB0CWJaACdLoABKoAAP7QyvFsUhavzXxA6QAAAA==",
  "webp-lossless": "UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAAAdQvHoUuf+BiOh/AAA=",
  "webp-transparent": "UklGRlQAAABXRUJQVlA4WAoAAAAQAAAAAgAAAQAAQUxQSAcAAAAAWlpaWlpaAFZQOCAmAAAAsAEAnQEqAwACAAdAliWgAnS6AASqAAD+0MrxbFIWr818QOkAAAA=",
  "gif": "R0lGODdhAwACAIEAAB54yAAAAAAAAAAAACwAAAAAAwACAAAIBgABCBwYEAA7",
} as const;
export type TinyPicture = keyof typeof TINY;

export interface PictureBytesOptions {
  type?: TinyPicture;
  width?: number;
  height?: number;
  /** Bytes added after the picture, so two files differ. */
  extra?: readonly number[];
}

export function pictureBytes(options: PictureBytesOptions = {}) {
  const { type = "png", width = 3, height = 2, extra = [] } = options;
  const tiny = Uint8Array.from(atob(TINY[type]), (char) => char.charCodeAt(0));
  const bytes = new Uint8Array([...tiny, ...extra]);
  const view = new DataView(bytes.buffer);
  if (type === "png") {
    view.setUint32(16, width);
    view.setUint32(20, height);
  } else if (type === "jpg") {
    const frame = bytes.findIndex((byte, at) => byte === 0xFF && bytes[at + 1] === 0xC0);
    view.setUint16(frame + 5, height);
    view.setUint16(frame + 7, width);
  } else if (type === "webp") {
    view.setUint16(26, width, true);
    view.setUint16(28, height, true);
  } else if (type === "webp-lossless") {
    view.setUint32(21, ((width - 1) | ((height - 1) << 14)) >>> 0, true);
  } else if (type === "webp-transparent") {
    // 24-bit fields: the byte after the width's is the height's first, so the width is written before it.
    view.setUint32(24, (width - 1) | (((height - 1) & 0xFF) << 24), true);
    view.setUint16(28, (height - 1) >> 8, true);
  }
  return bytes;
}

/** Over the pixel limit in a file of under 100 bytes. */
export const TOO_MANY_PIXELS = pictureBytes({ width: 12_001, height: 1 });
