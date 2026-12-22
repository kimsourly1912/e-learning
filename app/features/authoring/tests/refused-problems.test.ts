import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import { refusedProblems } from "~/features/authoring/utils/refused-problems";

describe("the problems of a refused save", () => {
  it("gives the list the server sent", () => {
    const problems = [{ code: "ELEMENT_NOT_ALLOWED", element: "chart" }];
    expect(refusedProblems(new ORPCError("DOCUMENT_INVALID", { status: 400, data: { problems } }))).toEqual(problems);
  });

  it("gives an empty list when there is none, or it isn't a list", () => {
    expect(refusedProblems(new Error("offline"))).toEqual([]);
    expect(refusedProblems(new ORPCError("DOCUMENT_INVALID", { status: 400 }))).toEqual([]);
    expect(refusedProblems(new ORPCError("DOCUMENT_INVALID", { status: 400, data: { problems: "many" } }))).toEqual([]);
  });
});
