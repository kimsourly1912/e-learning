import { describe, expect, it } from "vitest";
import { MAX_JSON_BODY_BYTES, MAX_UPLOAD_BODY_BYTES, readLimitedBody, rpcBodyRule } from "#server/utils/request-body";

const json = { method: "POST", contentType: "application/json", contentLength: "120", uploadAccess: "allow" } as const;
const upload = { method: "POST", contentType: "multipart/form-data; boundary=x", contentLength: "5000", uploadAccess: "allow" } as const;

function streamOf(chunks: number[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const size of chunks) controller.enqueue(new Uint8Array(size).fill(7));
      controller.close();
    },
  });
}

describe("rpcBodyRule", () => {
  it("doesn't read a body for GET and HEAD", () => {
    expect(rpcBodyRule({ ...json, method: "GET" })).toEqual({ kind: "none" });
    expect(rpcBodyRule({ ...json, method: "head" })).toEqual({ kind: "none" });
  });

  it("reads JSON and author uploads with their own limits", () => {
    expect(rpcBodyRule(json)).toEqual({ kind: "read", maxBytes: MAX_JSON_BODY_BYTES });
    expect(rpcBodyRule({ ...json, uploadAccess: "unauthenticated" })).toEqual({ kind: "read", maxBytes: MAX_JSON_BODY_BYTES });
    expect(rpcBodyRule(upload)).toEqual({ kind: "read", maxBytes: MAX_UPLOAD_BODY_BYTES });
  });

  it("refuses an upload from a visitor or a learner before reading it", () => {
    expect(rpcBodyRule({ ...upload, uploadAccess: "unauthenticated" })).toMatchObject({ kind: "refuse", status: 401, code: "UNAUTHENTICATED" });
    expect(rpcBodyRule({ ...upload, uploadAccess: "forbidden" })).toMatchObject({ kind: "refuse", status: 403, code: "FORBIDDEN" });
    expect(rpcBodyRule({ ...upload, contentType: " Multipart/Form-Data; boundary=x", uploadAccess: "forbidden" })).toMatchObject({ status: 403 });
  });

  it("refuses a declared length over the limit at once", () => {
    expect(rpcBodyRule({ ...json, contentLength: String(MAX_JSON_BODY_BYTES + 1) })).toMatchObject({ status: 413, code: "PAYLOAD_TOO_LARGE" });
    expect(rpcBodyRule({ ...upload, contentLength: String(MAX_UPLOAD_BODY_BYTES + 1) })).toMatchObject({ status: 413 });
    expect(rpcBodyRule({ ...upload, contentLength: String(MAX_UPLOAD_BODY_BYTES) })).toEqual({ kind: "read", maxBytes: MAX_UPLOAD_BODY_BYTES });
  });

  it("still reads with a limit when the length is missing or not a number", () => {
    expect(rpcBodyRule({ ...json, contentLength: null })).toEqual({ kind: "read", maxBytes: MAX_JSON_BODY_BYTES });
    expect(rpcBodyRule({ ...json, contentLength: "-5" })).toEqual({ kind: "read", maxBytes: MAX_JSON_BODY_BYTES });
  });
});

describe("readLimitedBody", () => {
  it("returns the whole body when it fits", async () => {
    const bytes = await readLimitedBody({ body: streamOf([3, 4]), maxBytes: 7 });
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect((bytes as Uint8Array).byteLength).toBe(7);
  });

  it("stops as soon as the body passes the limit, whatever the declared length said", async () => {
    expect(await readLimitedBody({ body: streamOf([4, 4]), maxBytes: 7 })).toBe("too_large");
  });

  it("gives an empty body for a request without one", async () => {
    expect(await readLimitedBody({ body: null, maxBytes: 7 })).toEqual(new Uint8Array(0));
  });
});
