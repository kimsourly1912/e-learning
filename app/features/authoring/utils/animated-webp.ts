// A moving WebP says so in its header: an extended file starts with a VP8X chunk whose flags have the animation bit.
// A crop would keep one frame only, so such a picture skips the editor.

const ANIMATION = 0x02;

export async function isMovingWebp(file: Blob) {
  if (file.type !== "image/webp") return false;
  // "RIFF", the size, "WEBP", "VP8X", the chunk's size, then the flags.
  const header = new Uint8Array(await file.slice(0, 21).arrayBuffer());
  const text = String.fromCharCode(...header);
  return text.slice(0, 4) === "RIFF" && text.slice(8, 16) === "WEBPVP8X" && ((header[20] ?? 0) & ANIMATION) !== 0;
}
