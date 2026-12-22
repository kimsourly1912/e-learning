import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import { missingImageNumbers, missingImageSrcs } from "~/features/authoring/utils/missing-images";

const body = [
  "Intro",
  "",
  "![First](/files/a.png)",
  "",
  "- ![Second](/files/b.png)",
  "",
  '![Third](/files/c.png "A title")',
  "",
].join("\n");

describe("missingImageSrcs", () => {
  it("reads the addresses from an IMAGE_MISSING error", () => {
    const error = new ORPCError("IMAGE_MISSING", { status: 409, data: { srcs: ["/files/b.png", "/files/c.png"] } });
    expect(missingImageSrcs(error)).toEqual(["/files/b.png", "/files/c.png"]);
  });

  it("returns nothing for other errors or a malformed body", () => {
    expect(missingImageSrcs(new ORPCError("VERSION_CONFLICT", { status: 409, data: { srcs: ["/x"] } }))).toEqual([]);
    expect(missingImageSrcs(new ORPCError("IMAGE_MISSING", { status: 409 }))).toEqual([]);
    expect(missingImageSrcs(new ORPCError("IMAGE_MISSING", { status: 409, data: { srcs: "nope" } }))).toEqual([]);
    expect(missingImageSrcs(new Error("boom"))).toEqual([]);
  });
});

describe("missingImageNumbers", () => {
  it("counts images from the top, nested ones and ones with a title included", () => {
    expect(missingImageNumbers({ markdown: body, srcs: ["/files/b.png", "/files/c.png"] })).toEqual([2, 3]);
    expect(missingImageNumbers({ markdown: body, srcs: ["/files/a.png"] })).toEqual([1]);
  });

  it("leaves out an image that isn't in the text, and handles empty text", () => {
    const withoutB = body.replace("- ![Second](/files/b.png)", "");
    expect(missingImageNumbers({ markdown: withoutB, srcs: ["/files/b.png"] })).toEqual([]);
    expect(missingImageNumbers({ markdown: withoutB, srcs: ["/files/c.png"] })).toEqual([2]);
    expect(missingImageNumbers({ markdown: "", srcs: ["/files/b.png"] })).toEqual([]);
    expect(missingImageNumbers({ markdown: body, srcs: [] })).toEqual([]);
  });

  it("ignores a link that isn't an image", () => {
    expect(missingImageNumbers({ markdown: "[a](/files/a.png)", srcs: ["/files/a.png"] })).toEqual([]);
  });
});
