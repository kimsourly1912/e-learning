import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import { missingImageNumbers, missingImageSrcs } from "~/features/authoring/missing-images";

const image = (src: string) => ({ type: "image", attrs: { src, alt: "" } });
const body = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
    image("/files/a.png"),
    { type: "bulletList", content: [{ type: "listItem", content: [image("/files/b.png")] }] },
    image("/files/c.png"),
  ],
};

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
  it("counts images from the top, nested ones included", () => {
    expect(missingImageNumbers(body, ["/files/b.png", "/files/c.png"])).toEqual([2, 3]);
    expect(missingImageNumbers(body, ["/files/a.png"])).toEqual([1]);
  });

  it("drops an image the author already deleted, and handles an empty or missing body", () => {
    const withoutB = { ...body, content: [body.content[0], body.content[1], body.content[3]] };
    expect(missingImageNumbers(withoutB, ["/files/b.png"])).toEqual([]);
    expect(missingImageNumbers(null, ["/files/b.png"])).toEqual([]);
    expect(missingImageNumbers(body, [])).toEqual([]);
  });
});
