import * as v from "valibot";

// Author values both sides need (M27, decision 0067). The server decides every rule (banned words, the wait after a
// rejection, whether applications are open); forms use these for early messages only.

export const PUBLIC_NAME_MIN = 2;
export const PUBLIC_NAME_MAX = 50;
export const TEACHES_MAX = 500;
export const SAMPLE_URL_MAX = 300;
export const DECISION_REASON_MAX = 500;
export const BIO_MAX = 500;

/** What the header and /become-an-author need to know about the signed-in user's own request. */
export const APPLICATION_STATES = ["none", "pending", "rejected"] as const;
export type ApplicationState = (typeof APPLICATION_STATES)[number];

/** Characters as people and SQLite count them, not UTF-16 units: an emoji is one. */
function characters(value: string) {
  return [...value].length;
}

/** One line: composed accents, no control or invisible characters (they can reorder or hide text), single spaces. */
function cleanLine(value: string) {
  return value.normalize("NFC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").replace(/\p{Cc}/gu, "").trim();
}

/** Longer text: line breaks stay, other control characters go. */
function cleanText(value: string) {
  return value.replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n\t]/gu, "").trim();
}

export const publicNameSchema = v.pipe(
  v.string(),
  v.transform(cleanLine),
  v.check((value) => characters(value) >= PUBLIC_NAME_MIN, `A public name has at least ${PUBLIC_NAME_MIN} characters`),
  v.check((value) => characters(value) <= PUBLIC_NAME_MAX, `A public name has at most ${PUBLIC_NAME_MAX} characters`),
  v.regex(/\p{L}/u, "Use at least one letter"),
);

interface LongTextOptions {
  max: number;
  empty?: string;
}

/** Text over several lines: required with `empty`'s message when that is given. */
export function longText(options: LongTextOptions) {
  const { max, empty } = options;
  return v.pipe(
    v.string(),
    v.transform(cleanText),
    v.check((value) => empty === undefined || value.length > 0, empty ?? ""),
    v.check((value) => characters(value) <= max, `Use at most ${max} characters`),
  );
}

export const teachesSchema = longText({ max: TEACHES_MAX, empty: "Say what you will teach" });
export const decisionReasonSchema = longText({ max: DECISION_REASON_MAX, empty: "Give a reason" });
export const bioSchema = longText({ max: BIO_MAX });

/** An https link, shown to the admin as text. The server never opens it. */
export const sampleUrlSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(SAMPLE_URL_MAX, `A link has at most ${SAMPLE_URL_MAX} characters`),
  v.regex(/^https:\/\/[^\s\p{Cc}\p{Cf}]+$/u, "Use a link that starts with https://"),
  v.check((value) => URL.canParse(value), "This isn't a valid link"),
);
