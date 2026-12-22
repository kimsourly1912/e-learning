import { describe, expect, it } from "vitest";
import { isMovingWebp } from "~/features/authoring/utils/animated-webp";

function webp(options: { chunk: string; flags: number; type?: string }) {
  const { chunk, flags, type = "image/webp" } = options;
  return new File([`RIFF\0\0\0\0WEBP${chunk}\n\0\0\0`, new Uint8Array([flags, 0, 0, 0])], "picture", { type });
}

describe("isMovingWebp", () => {
  it("reads the animation flag of the VP8X header", async () => {
    expect(await isMovingWebp(webp({ chunk: "VP8X", flags: 0x02 }))).toBe(true);
    // A see-through still picture.
    expect(await isMovingWebp(webp({ chunk: "VP8X", flags: 0x10 }))).toBe(false);
  });

  it("is false for a plain WebP, another type and a cut file", async () => {
    expect(await isMovingWebp(webp({ chunk: "VP8 ", flags: 0x02 }))).toBe(false);
    expect(await isMovingWebp(webp({ chunk: "VP8X", flags: 0x02, type: "image/png" }))).toBe(false);
    expect(await isMovingWebp(new File(["RIFF"], "picture", { type: "image/webp" }))).toBe(false);
  });
});
