-- M20: course and lesson addresses use the row's id (decision 0054). Slugs are hidden, written from the title, and
-- may repeat, so the slug locks and the unique slug indexes go. Both slug columns stay (the slug CHECK names them).
-- Safe with the M18 code still live during the deploy: it never needs the triggers or the indexes to save, only to
-- refuse. lessons.slug_locked_at stays one more deploy (the live code still writes it) and goes in 0016.
DROP TRIGGER IF EXISTS `courses_slug_locked`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `lessons_slug_locked`;--> statement-breakpoint
DROP INDEX `courses_slug_unique`;--> statement-breakpoint
DROP INDEX `lessons_course_slug_unique`;
