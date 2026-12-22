import { describe, expect, it } from "vitest";
import { COVER_MAX_BYTES, coverFileSchema, lessonPdfFileSchema } from "#shared/courses";
import { uploadProblem } from "~/features/authoring/utils/messages";

function fileOf(options: { bytes: number; type: string }) {
  const { bytes, type } = options;
  return new File([new Uint8Array(bytes)], "picked", { type });
}

describe("uploadProblem", () => {
  it("lets an image at the limit through", () => {
    expect(uploadProblem({ schema: coverFileSchema, file: fileOf({ bytes: COVER_MAX_BYTES, type: "image/png" }) })).toBeNull();
  });

  it("says how large an image over the limit is and what the limit is", () => {
    const file = fileOf({ bytes: Math.round(3.4 * 1024 * 1024), type: "image/jpeg" });
    expect(uploadProblem({ schema: coverFileSchema, file })).toBe("This image is 3.4 MB. It can be at most 2 MB: choose a smaller one.");
  });

  it("names the allowed types for a file of another type", () => {
    expect(uploadProblem({ schema: coverFileSchema, file: fileOf({ bytes: 10, type: "image/svg+xml" }) }))
      .toBe("This file type is not allowed. Choose a PNG, JPEG or WebP image.");
  });

  it("uses the PDF limit for a PDF", () => {
    const file = fileOf({ bytes: 11 * 1024 * 1024, type: "application/pdf" });
    expect(uploadProblem({ schema: lessonPdfFileSchema, file })).toBe("This PDF is 11.0 MB. It can be at most 10 MB: choose a smaller one.");
  });
});
