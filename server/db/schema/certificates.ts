import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { CERTIFICATE_NAME_LETTERS } from "#shared/profiles";
import { user } from "./auth";
import { courses } from "./courses";
import { examTries } from "./exams";

// Certificates (data-model.md "certificates"; plan M10 inserts, M11 reads and fixes names, M21 adds the claim).
// Written once: in the batch that closes the passed exam try (or the learner's next exam page read), or, for a course
// with the exam off, in the certificate.claim batch. Each keeps its own copy of the name and course title, so it stays
// true when the course changes or is unpublished (agreed). Only certificateIssueSteps writes a row.

/** A GLOB character class of what a name may hold: the Latin letters the font draws, space, hyphen, apostrophe. */
const NAME_CHARACTERS = `${CERTIFICATE_NAME_LETTERS}'' -`;

export const certificates = sqliteTable(
  "certificates",
  {
    // 128 random bits in base62 (newCertificateId), never v7: it is a public URL (/verify/<id>, the QR code).
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Restrict: a course with certificates is never deleted.
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "restrict" }),
    // The server-graded pass it came from; null for a certificate earned by finishing every lesson of a course with
    // the exam off (M21, decision 0057). SQLite skips the composite key below when this column is null.
    examTryId: text("exam_try_id"),
    // Copied from profiles.certificate_name at issue.
    fullName: text("full_name").notNull(),
    // Copied from the course at issue.
    courseTitle: text("course_title").notNull(),
    issuedAt: integer("issued_at").notNull(),
    // Set when the author fixes a typo on request (M11).
    nameCorrectedAt: integer("name_corrected_at"),
    version: integer("version").notNull().default(1),
  },
  (table) => [
    // The try belongs to this learner and this course. Cascade: only reached through a user delete.
    foreignKey({
      name: "certificates_exam_try_fk",
      columns: [table.examTryId, table.userId, table.courseId],
      foreignColumns: [examTries.id, examTries.userId, examTries.courseId],
    }).onDelete("cascade"),
    check("certificates_id_format", sql`length(${table.id}) = 22 and ${table.id} not glob '*[^0-9A-Za-z]*'`),
    check("certificates_full_name_length", sql`length(trim(${table.fullName})) between 1 and 100`),
    // Latin letters only for v1 (owner's decision, Dec 12, 2026): the certificate font has no other glyphs.
    check("certificates_full_name_characters", sql`${table.fullName} not glob ${sql.raw(`'*[^${NAME_CHARACTERS}]*'`)}`),
    check("certificates_course_title_length", sql`length(trim(${table.courseTitle})) between 1 and 120`),
    check("certificates_version", sql`${table.version} >= 1`),
    // One certificate per learner and course; a double submit or two racing reads can't issue a second.
    uniqueIndex("certificates_one_per_course").on(table.userId, table.courseId),
    uniqueIndex("certificates_exam_try_unique").on(table.examTryId),
    // My learning (M11).
    index("certificates_mine_idx").on(table.userId, sql`${table.issuedAt} desc`),
  ],
);
