import * as v from "valibot";
import { COURSE_REPORT_REASONS, courseReportNoteSchema } from "#shared/course-reports";
import { idSchema } from "#shared/courses";
import { contractBase } from "./base";

// Course reports (M28, decision 0078). The reporter comes from the session. The admin's side is admin.courseReport.

export const courseReportCreateInputSchema = v.pipe(
  v.strictObject({
    courseId: idSchema,
    reason: v.picklist(COURSE_REPORT_REASONS),
    note: v.optional(courseReportNoteSchema),
  }),
  v.forward(v.partialCheck([["reason"], ["note"]], (input) => input.reason !== "other" || input.note !== undefined, "Say what is wrong"), ["note"]),
);

export const courseReportCreateResultSchema = v.object({ reported: v.literal(true) });

export type CourseReportCreateInput = v.InferOutput<typeof courseReportCreateInputSchema>;

export const courseReportContract = {
  /**
   * Verified learners: a course they may study now. 404 COURSE_NOT_FOUND; 400 REPORT_OWN_COURSE for the caller's own; 409
   * REPORT_ALREADY_OPEN while their earlier report of it waits. 5 a minute per learner, nickname reports included (429).
   */
  create: contractBase.meta({ policy: "courseReport.create" }).input(courseReportCreateInputSchema).output(courseReportCreateResultSchema),
};
