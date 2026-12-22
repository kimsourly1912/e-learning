// A picture over the upload limit is made smaller in the browser before it is sent (decision 0063), so a photo from a
// phone just works. The server's own limit and checks stay as they are.

/** The longest side kept: more than twice the lesson's text width, so it stays sharp on a dense screen. */
const MAX_SIDE = 2400;
const QUALITY = 0.85;
const SMALLER = 0.75;
const TRIES = 8;

function encode(options: { bitmap: ImageBitmap; scale: number; type: string }) {
  const { bitmap, scale, type } = options;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

/** The picture in at most `maxBytes` (the file itself when it already fits), or null when the browser can't read it. */
export async function shrinkImage(options: { file: File; maxBytes: number }): Promise<File | null> {
  const { file, maxBytes } = options;
  if (file.size <= maxBytes) return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    let scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    let type = "image/webp";
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      let blob = await encode({ bitmap, scale, type });
      // A browser that can't write WebP gives a PNG instead: a photo is far smaller as a JPEG, and it has no see-through parts.
      if (blob && blob.type !== type && file.type === "image/jpeg") {
        type = "image/jpeg";
        blob = await encode({ bitmap, scale, type });
      }
      if (!blob) return null;
      if (blob.size <= maxBytes) return new File([blob], file.name, { type: blob.type });
      scale *= SMALLER;
    }
    return null;
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}
