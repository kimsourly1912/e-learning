import type { AdminCourseReportGroup } from "#shared/contracts/admin";
import type { getAdminCourses } from "#server/features/courses";
import type { countReasonsOfCourses, listCourseReportGroups, listNotesOfCourses } from "./course-reports.repository";

export interface CourseReportParts {
  groups: Awaited<ReturnType<typeof listCourseReportGroups>>;
  courses: Awaited<ReturnType<typeof getAdminCourses>>;
  /** Public names by user id. */
  names: ReadonlyMap<string, string>;
  reasons: Awaited<ReturnType<typeof countReasonsOfCourses>>;
  notes: Awaited<ReturnType<typeof listNotesOfCourses>>;
}

/** What the admin sees: the course, how many reports, why and the notes. Never who reported. */
export function toCourseReportGroups(parts: CourseReportParts): AdminCourseReportGroup[] {
  const { groups, courses, names, reasons, notes } = parts;
  return groups.flatMap((group) => {
    const course = courses.get(group.courseId);
    // Deleted between the reads. A course that was ever open to learners never becomes a draft again.
    if (!course) return [];
    return [{
      courseId: course.id,
      title: course.title,
      ownerId: course.ownerId,
      ownerName: names.get(course.ownerId) ?? null,
      courseStatus: course.status === "published" ? ("published" as const) : ("unpublished" as const),
      takenDown: course.takenDownAt !== null,
      courseVersion: course.version,
      reportCount: group.reportCount,
      reasons: reasons.filter((row) => row.courseId === course.id).map(({ reason, count }) => ({ reason, count })),
      notes: notes.filter((row) => row.courseId === course.id).map(({ reason, note, createdAt }) => ({ reason, note: note ?? "", createdAt })),
      // min and max of a group are never null; the driver's type doesn't know that.
      firstReportedAt: group.firstReportedAt ?? 0,
      lastReportedAt: group.lastReportedAt ?? 0,
      lastResolvedAt: group.lastResolvedAt,
    }];
  });
}
