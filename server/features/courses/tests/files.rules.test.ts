import { describe, expect, it } from "vitest";
import { isFileKeySaved, parseFileKey } from "#server/features/courses/files.rules";
import type { FileOwnerRows } from "#server/features/courses/files.rules";

const OWNER = "0190a000-0000-7000-8000-000000000001";
const FILE = "0190a000-0000-7000-8000-0000000000aa";

describe("parseFileKey", () => {
  it("reads the folder and owner of the keys this feature writes", () => {
    expect(parseFileKey(`covers/${OWNER}/${FILE}.png`)).toEqual({ folder: "cover", ownerId: OWNER });
    expect(parseFileKey(`lesson-pdfs/${OWNER}/${FILE}.pdf`)).toEqual({ folder: "lessonPdf", ownerId: OWNER });
    expect(parseFileKey(`lesson-images/${OWNER}/${FILE}.webp`)).toEqual({ folder: "lessonImage", ownerId: OWNER });
  });

  it("is null for any other key, so the sweep leaves it alone", () => {
    expect(parseFileKey(`certificates/${OWNER}/${FILE}.pdf`)).toBeNull();
    expect(parseFileKey(`covers/not-a-uuid/${FILE}.png`)).toBeNull();
    expect(parseFileKey(`covers/${OWNER}/${FILE}.svg`)).toBeNull();
    expect(parseFileKey(`covers/${OWNER}/sub/${FILE}.png`)).toBeNull();
    expect(parseFileKey(`covers/${OWNER}/${FILE.toUpperCase()}.png`)).toBeNull();
  });
});

describe("isFileKeySaved", () => {
  const cover = `covers/${OWNER}/${FILE}.png`;
  const pdf = `lesson-pdfs/${OWNER}/${FILE}.pdf`;
  const image = `lesson-images/${OWNER}/${FILE}.png`;
  const owners: FileOwnerRows = {
    covers: new Map([[OWNER, [cover]]]),
    lessons: new Map([[OWNER, { pdfKeys: [pdf], imageKeys: [image] }]]),
  };
  const saved = (key: string) => isFileKeySaved({ key, parsed: parseFileKey(key)!, owners });

  it("is true only for the exact key a row points at", () => {
    expect(saved(cover)).toBe(true);
    expect(saved(pdf)).toBe(true);
    expect(saved(image)).toBe(true);
    expect(saved(`covers/${OWNER}/0190a000-0000-7000-8000-0000000000bb.png`)).toBe(false);
    expect(saved(`lesson-images/${OWNER}/0190a000-0000-7000-8000-0000000000bb.png`)).toBe(false);
  });

  it("is false when the owner row is gone", () => {
    const empty: FileOwnerRows = { covers: new Map(), lessons: new Map() };
    expect(isFileKeySaved({ key: pdf, parsed: parseFileKey(pdf)!, owners: empty })).toBe(false);
    expect(isFileKeySaved({ key: cover, parsed: parseFileKey(cover)!, owners: empty })).toBe(false);
  });
});
