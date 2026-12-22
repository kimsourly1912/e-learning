// The dev server's mock courses (server/dev/seed.ts). The videos are Blender's open films, as placeholders.
import type { QuestionInput } from "#shared/questions";

interface SingleOptions {
  prompt: string;
  right: string;
  wrong: string[];
}

/** A single-choice question; the first text is the right one. Choices are rotated so it is not always first. */
function single(options: SingleOptions): QuestionInput {
  const { prompt, right, wrong } = options;
  const choices = [right, ...wrong].map((text, index) => ({ text, correct: index === 0 }));
  const shift = prompt.length % choices.length;
  return { type: "single", prompt, explanation: null, choices: [...choices.slice(shift), ...choices.slice(0, shift)] };
}

interface TruthOptions {
  prompt: string;
  correct: boolean;
}

function truth(options: TruthOptions): QuestionInput {
  const { prompt, correct } = options;
  return { type: "true_false", prompt, explanation: null, correct };
}

const text = (value: string) => ({ type: "text", text: value });
const paragraph = (value: string) => ({ type: "paragraph", content: [text(value)] });
const heading = (value: string) => ({ type: "heading", attrs: { level: 2 }, content: [text(value)] });
const list = (...items: string[]) => ({
  type: "bulletList",
  content: items.map((item) => ({ type: "listItem", content: [paragraph(item)] })),
});
const code = (language: string, value: string) => ({ type: "codeBlock", attrs: { language }, content: [text(value)] });
const doc = (...content: unknown[]) => ({ type: "doc", content });

export type MockLesson =
  | { type: "video"; title: string; seconds: number; ref: string }
  | { type: "document"; title: string; seconds: number; body: unknown }
  | { type: "quiz"; title: string; seconds: number; questions: QuestionInput[] };

export interface MockCourse {
  /** Also how the seed finds the course again: its address is the id the service gives it (decision 0054). */
  title: string;
  category: { name: string; slug: string };
  summary: string;
  description: string;
  sections: { title: string; lessons: MockLesson[]; exam: QuestionInput[] }[];
}

export const MOCK_COURSES: MockCourse[] = [
  {
    title: "Web Development Basics",
    category: { name: "Programming", slug: "programming" },
    summary: "Build your first web page with HTML, CSS and a little JavaScript.",
    description: "A short beginner course: the structure of a page, how to style it and how to make it react to clicks. No experience needed.",
    sections: [
      {
        title: "HTML: the structure",
        lessons: [
          { type: "video", title: "Welcome to the course", seconds: 635, ref: "aqz-KE-bpKQ" },
          {
            type: "document",
            title: "Your first HTML page",
            seconds: 480,
            body: doc(
              heading("What is HTML?"),
              paragraph("HTML describes what is on a page: headings, text, links, images and forms. The browser reads it and draws the page."),
              code("html", "<!doctype html>\n<html>\n  <body>\n    <h1>Hello</h1>\n    <p>My first page.</p>\n  </body>\n</html>"),
              heading("Tags you will use most"),
              list("h1 to h6 for headings", "p for a paragraph", "a for a link", "img for an image", "ul, ol and li for lists"),
            ),
          },
          {
            type: "quiz",
            title: "Check: HTML",
            seconds: 180,
            questions: [
              single({ prompt: "Which tag makes a link?", right: "a", wrong: ["link", "href", "url"] }),
              truth({ prompt: "The h1 tag is the highest level heading.", correct: true }),
              { type: "fill_blank", prompt: "The tag for a paragraph is ____.", explanation: "Paragraphs use the p tag.", acceptedAnswers: ["p", "<p>"] },
            ],
          },
        ],
        exam: [
          single({
            prompt: "What does HTML describe?",
            right: "The structure and content of a page",
            wrong: ["The server's database", "The network speed", "The screen size"],
          }),
          single({ prompt: "Which tag shows an image?", right: "img", wrong: ["pic", "image", "src"] }),
          single({ prompt: "Which attribute holds a link's address?", right: "href", wrong: ["src", "alt", "url"] }),
          single({ prompt: "Which list is numbered?", right: "ol", wrong: ["ul", "li", "dl"] }),
          truth({ prompt: "An img tag should have alt text for people who can't see it.", correct: true }),
          truth({ prompt: "Browsers refuse to show a page that has a paragraph.", correct: false }),
          single({
            prompt: "Which tag holds the visible part of a page?",
            right: "body",
            wrong: ["head", "title", "meta"],
          }),
        ],
      },
      {
        title: "CSS: the style",
        lessons: [
          { type: "video", title: "Colors and layout", seconds: 888, ref: "eRsGyueVLvQ" },
          {
            type: "document",
            title: "Selectors and the box model",
            seconds: 600,
            body: doc(
              heading("Selectors"),
              paragraph("A CSS rule picks elements with a selector, then sets their properties."),
              code("css", ".card {\n  padding: 16px;\n  border: 1px solid #ddd;\n  color: #222;\n}"),
              heading("The box model"),
              list("content: the text or image", "padding: space inside the border", "border: the line around the box", "margin: space outside the border"),
            ),
          },
          {
            type: "quiz",
            title: "Check: CSS",
            seconds: 180,
            questions: [
              single({
                prompt: "Which selector picks every element with class card?",
                right: ".card",
                wrong: ["#card", "card", "*card"],
              }),
              {
                type: "matching",
                prompt: "Match each property to what it does.",
                explanation: null,
                pairs: [
                  { left: "color", right: "Text color" },
                  { left: "margin", right: "Space outside" },
                  { left: "padding", right: "Space inside" },
                ],
              },
            ],
          },
        ],
        exam: [
          single({
            prompt: "What does CSS control?",
            right: "How a page looks",
            wrong: ["Where data is stored", "Which server runs", "The domain name"],
          }),
          single({
            prompt: "Which selector picks the element with id nav?",
            right: "#nav",
            wrong: [".nav", "nav()", "@nav"],
          }),
          single({
            prompt: "Which property changes text size?",
            right: "font-size",
            wrong: ["text-style", "size", "font-weight"],
          }),
          single({
            prompt: "Which value of display makes a flexible row by default?",
            right: "flex",
            wrong: ["block", "inline", "none"],
          }),
          truth({ prompt: "Padding is inside the border.", correct: true }),
          truth({ prompt: "Margin is inside the border.", correct: false }),
          single({
            prompt: "Which property sets the background color?",
            right: "background-color",
            wrong: ["color", "fill-color", "bg"],
          }),
        ],
      },
      {
        title: "JavaScript: the behavior",
        lessons: [
          { type: "video", title: "Making a page react", seconds: 734, ref: "R6MlUcmOul8" },
          {
            type: "document",
            title: "Variables and events",
            seconds: 540,
            body: doc(
              heading("A click handler"),
              paragraph("JavaScript can listen for what the visitor does and change the page."),
              code("js", "const button = document.querySelector(\"button\");\nlet count = 0;\nbutton.addEventListener(\"click\", () => {\n  count += 1;\n  button.textContent = `Clicked ${count} times`;\n});"),
              list("const: a name you don't reassign", "let: a name you can change", "addEventListener: run code when something happens"),
            ),
          },
          {
            type: "quiz",
            title: "Check: JavaScript",
            seconds: 180,
            questions: [
              single({
                prompt: "Which keyword declares a name you can't reassign?",
                right: "const",
                wrong: ["let", "var", "def"],
              }),
              {
                type: "ordering",
                prompt: "Put the steps of a click counter in order.",
                explanation: null,
                items: ["Find the button", "Listen for clicks", "Add one to the count", "Show the new count"],
              },
            ],
          },
        ],
        exam: [
          single({
            prompt: "Which method runs code when a button is clicked?",
            right: "addEventListener",
            wrong: ["onPageLoad", "querySelector", "setStyle"],
          }),
          single({ prompt: "Which value is a boolean?", right: "true", wrong: ["\"true\"", "1.5", "[]"] }),
          single({
            prompt: "How do you write a comment on one line?",
            right: "// comment",
            wrong: ["<!-- comment -->", "# comment", "** comment"],
          }),
          truth({ prompt: "A variable declared with let can be changed.", correct: true }),
          truth({ prompt: "JavaScript and Java are the same language.", correct: false }),
          single({
            prompt: "What does querySelector return when nothing matches?",
            right: "null",
            wrong: ["0", "An error page", "An empty string"],
          }),
        ],
      },
    ],
  },
];
