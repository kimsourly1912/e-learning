import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { zipSync } from "fflate";

// Course files (.zip, course/v1) for the e2e tests, made from the example folder the site publishes
// (public/course-format/example), the same one `pnpm format:build` writes and a test keeps passing the check.

const EXAMPLE = "public/course-format/example";

function filesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

export interface CourseZipOptions {
  /** Paths (inside the zip) to leave out. */
  omit?: string[];
  /** Changes course.json before it is zipped. */
  edit?: (manifest: Record<string, unknown>) => void;
}

/** The example course as a .zip, as right-click > Compress would make it (course.json at the top). */
export function exampleCourseZip(options: CourseZipOptions = {}) {
  const { omit = [], edit } = options;
  const files: Record<string, Uint8Array> = {};
  for (const path of filesUnder(EXAMPLE)) {
    const name = relative(EXAMPLE, path).split("\\").join("/");
    if (omit.includes(name)) continue;
    if (name === "course.json" && edit) {
      const manifest = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
      edit(manifest);
      files[name] = new TextEncoder().encode(JSON.stringify(manifest));
    } else {
      files[name] = readFileSync(path);
    }
  }
  return Buffer.from(zipSync(files));
}

/** A zip with an unknown top-level field and a lesson file that course.json still names but the zip no longer holds. `title` tells it from other tests' courses. */
export function brokenCourseZip(title = "Broken course") {
  return exampleCourseZip({
    omit: ["lessons/02-where.md"],
    edit: (manifest) => {
      manifest.title = title;
      manifest.author = "Sam";
    },
  });
}
