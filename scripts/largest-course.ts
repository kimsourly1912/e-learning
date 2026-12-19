// Writes the largest course file one import allows (M19, decision 0056) to a .zip: `pnpm course:largest [path]`.
// For the staging checks in docs/verification.md: run the public check on it with curl, and import it from the dialog.
// It is the same file the local D1 test imports (server/features/courses/tests/largest-course.ts).
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { largestCourseZip } from "#server/features/courses/tests/largest-course";

const target = resolve(process.argv[2] ?? "largest-course.zip");
const bytes = largestCourseZip();
writeFileSync(target, bytes);
console.log(`wrote ${target} (${bytes.byteLength} bytes)`);
