// Stored pictures (decision 0076): how many pixels one may have, and the shape of its file name, which carries its width
// and height. The server makes and checks the names; the page reads the size to keep a picture's place while it loads.

/** The most pixels a picture may have: a 2 MB file can hold hundreds of millions, which freezes a phone. */
export const PICTURE_SIDE_MAX = 12_000;
export const PICTURE_PIXELS_MAX = 50_000_000;

/** The id every uploaded file's name starts with. A part of a pattern, like the three below. */
export const FILE_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SIDE = "[1-9][0-9]{0,4}";
const TYPE = "\\.(?:png|jpg|webp)";
/** What follows the id: -<width>x<height>, which names made before decision 0076 don't have, and the type. */
export const PICTURE_NAME_END = `(?:-${SIDE}x${SIDE})?${TYPE}`;
export const PICTURE_NAME = `${FILE_ID}${PICTURE_NAME_END}`;

export interface PictureSize {
  width: number;
  height: number;
}

const SIZE_IN_ADDRESS = new RegExp(`/${FILE_ID}-(${SIDE})x(${SIDE})${TYPE}$`);

/** The width and height in a stored picture's address, or null for an old name or any other address. */
export function pictureSizeOf(address: string): PictureSize | null {
  const match = SIZE_IN_ADDRESS.exec(address);
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null;
}
