// The largest course file one import allows (M19, decision 0056): 50 sections, 200 lessons (190 documents near the
// 100,000-character body limit, 10 quizzes), 1,000 questions, 100 images shown 300 times. Used to measure an import on
// local D1 (course-import.d1.test.ts).
import { COURSE_FILE_LIMITS } from "#shared/documents/course-file";
import { lessonFile, zipOf } from "./course-files";
import type { FolderFiles } from "./course-files";

/** A small PNG that differs by `n`, so the images are 100 different files. */
function png(n: number) {
  return new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, n & 0xFF, (n >> 8) & 0xFF, 1, 2, 3]);
}

/** About `length` characters of varied Markdown: headings, paragraphs, lists, a table, code, a tip. */
function longBody(options: { lesson: number; length: number; images: string[] }) {
  const { lesson, length, images } = options;
  const parts: string[] = images.map((image, index) => `![Diagram ${index + 1} of lesson ${lesson}](../${image})\n`);
  for (let block = 0; parts.join("\n").length < length - 600; block += 1) {
    parts.push(
      `## Part ${block + 1}`,
      `Lesson ${lesson} explains **SELECT** and \`WHERE\` with a [link](https://example.com/${block}). Rows are read, filtered and sorted; nothing is changed. ${"Plain words keep the parser busy. ".repeat(30)}`,
      "- First step\n- Second step\n  - A nested step\n- Third step",
      "| Column | Meaning |\n| --- | --- |\n| id | The row |\n| name | Its name |",
      "```sql\nSELECT id, name\nFROM users\nWHERE active = 1;\n```",
      "::tip\nRead the table before you write the query.\n::",
    );
  }
  return parts.join("\n\n");
}

export function largestCourseFiles(): FolderFiles {
  const { sections: sectionCount, lessons: lessonCount, images: imageCount, imageUses, questionsPerQuiz, questions } = COURSE_FILE_LIMITS;
  const files: FolderFiles = {};
  const quizzes = 8;
  const documents = lessonCount - quizzes - 2; // two videos
  const examPerSection = (questions - quizzes * questionsPerQuiz) / sectionCount;
  const images = Array.from({ length: imageCount }, (_, index) => `images/${index}.png`);
  for (const [index, image] of images.entries()) files[image] = png(index);
  const usesPerDocument = Math.floor((imageUses - 1) / documents);
  let extraUses = imageUses - 1 - usesPerDocument * documents;

  const lessons: unknown[] = [];
  for (let index = 0; index < documents; index += 1) {
    const count = usesPerDocument + (extraUses-- > 0 ? 1 : 0);
    const shown = Array.from({ length: count }, (_, use) => images[(index * 3 + use) % imageCount]!);
    const path = `lessons/${String(index).padStart(3, "0")}.md`;
    files[path] = lessonFile({ title: `Lesson ${index + 1}`, minutes: 10, body: longBody({ lesson: index, length: 97_000, images: shown }) });
    lessons.push({ type: "document", file: path });
  }
  for (let index = 0; index < 2; index += 1) lessons.push({ type: "video", title: `Video ${index + 1}`, video: "https://youtu.be/dQw4w9WgXcQ", minutes: 8 });
  for (let quiz = 0; quiz < quizzes; quiz += 1) {
    lessons.push({
      type: "quiz",
      title: `Quiz ${quiz + 1}`,
      minutes: 10,
      questions: Array.from({ length: questionsPerQuiz }, (_, n) => ({
        type: "single",
        prompt: `Quiz ${quiz + 1} question ${n + 1}: which keyword reads rows?`,
        explanation: "SELECT reads rows.",
        choices: [{ text: "SELECT", correct: true }, { text: "DROP", correct: false }, { text: "UPDATE", correct: false }],
      })),
    });
  }

  const perSection = lessons.length / sectionCount;
  const sections = Array.from({ length: sectionCount }, (_, index) => ({
    title: `Section ${index + 1}`,
    lessons: lessons.slice(index * perSection, (index + 1) * perSection),
    examQuestions: Array.from({ length: examPerSection }, (_, n) => ({ type: "true_false", prompt: `Section ${index + 1} statement ${n + 1}.`, correct: n % 2 === 0 })),
  }));
  files["course.json"] = JSON.stringify({ format: "course/v1", title: "The largest course", cover: images[0], examQuestionsPerTry: 10, sections });
  return files;
}

export function largestCourseZip() {
  return zipOf(largestCourseFiles());
}
