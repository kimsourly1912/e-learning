import { describe, expect, it } from "vitest";
import type { LessonView } from "#shared/contracts/lesson";
import { lessonDetailsToRequest, lessonToDetails } from "~/features/authoring/schemas/lesson-details";

function lessonView(changes: Partial<LessonView> = {}): LessonView {
  return {
    id: "l-1", type: "document", title: "Reading", slug: "reading", description: "About it", durationSeconds: 600, version: 3,
    video: null, pdfUrl: null, documentBody: "## Hello\n",
    ...changes,
  } as LessonView;
}

describe("lesson details", () => {
  it("a document sends its description, and no video", () => {
    const details = lessonToDetails(lessonView());
    expect(details).toEqual({ title: "Reading", durationSeconds: 600, videoLink: "", description: "About it" });
    expect(lessonDetailsToRequest({ type: "document", details })).toEqual({ title: "Reading", durationSeconds: 600, description: "About it" });
  });

  it.each([
    { video: { source: "youtube", ref: "dQw4w9WgXcQ" }, link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    { video: { source: "vimeo", ref: "76979871" }, link: "https://vimeo.com/76979871" },
  ] as const)("a $video.source video goes to its link and back, with no description", ({ video, link }) => {
    const details = lessonToDetails(lessonView({ type: "video", video, documentBody: null }));
    expect(details.videoLink).toBe(link);
    expect(lessonDetailsToRequest({ type: "video", details })).toEqual({ title: "Reading", durationSeconds: 600, video });
  });

  it("a video link that can't be read gives no request", () => {
    const details = { ...lessonToDetails(lessonView({ type: "video" })), videoLink: "https://example.com/film" };
    expect(lessonDetailsToRequest({ type: "video", details })).toBeNull();
  });

  it("a quiz sends its title and length only", () => {
    const details = lessonToDetails(lessonView({ type: "quiz", documentBody: null }));
    expect(lessonDetailsToRequest({ type: "quiz", details })).toEqual({ title: "Reading", durationSeconds: 600 });
  });
});
