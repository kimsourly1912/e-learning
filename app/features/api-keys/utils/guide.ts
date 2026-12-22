import { API_KEY_CALLS_PER_HOUR, COURSE_IMPORT_API_PATH, COURSE_LIST_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";
import { COURSE_FORMAT_CHECK_PATH } from "#shared/documents/course-file";

// The words and commands of the "Use an API key" guide on /course-format (decision 0058). Pure, so a test can read them.
// The address comes from the site's own config (NUXT_PUBLIC_SITE_URL), never from the request or from user input.

/** The heading anchor of the guide; the API keys page and the create dialog link to it. */
export const API_KEY_GUIDE_ANCHOR = "use-an-api-key";
export const API_KEY_GUIDE_PATH = `/course-format#${API_KEY_GUIDE_ANCHOR}`;

/** The variable the key lives in (the same name as in public/course-format/SKILL.md). */
export const API_KEY_ENV = "ELEARNING_API_KEY";

/** Calls one connection (IP) can make a minute on list, import and replace (RATE_LIMIT_API, decision 0058). */
export const API_CALLS_PER_MINUTE = 20;
export { API_KEY_CALLS_PER_HOUR };

export interface GuideCommandOptions {
  /** The site address with no trailing slash, for example https://learn.angder.app. */
  siteUrl: string;
}

export interface GuideCommands {
  setKeyPowerShell: string;
  setKeyUnix: string;
  agentSentence: string;
  zipPowerShell: string;
  zipUnix: string;
  checkPowerShell: string;
  checkUnix: string;
  importPowerShell: string;
  importUnix: string;
  listPowerShell: string;
  listUnix: string;
  replacePowerShell: string;
  replaceUnix: string;
  replaceUpdatePowerShell: string;
  replaceUpdateUnix: string;
}

export function guideCommands(options: GuideCommandOptions): GuideCommands {
  const site = options.siteUrl.replace(/\/+$/, "");
  const replaceUrl = `${site}${COURSE_REPLACE_API_PATH}?courseId=YOUR_COURSE_ID&expectedVersion=YOUR_VERSION`;
  // A course's open private update must be named, or the answer is 409 (decision 0073).
  const replaceUpdateUrl = `${replaceUrl}&updateId=YOUR_UPDATE_ID`;
  return {
    setKeyPowerShell: `$env:${API_KEY_ENV} = "el_..."`,
    setKeyUnix: `export ${API_KEY_ENV}=el_...`,
    agentSentence: `Read ${site}/course-format/SKILL.md. Then write my course, check it and import it as a draft. My API key is in the ${API_KEY_ENV} environment variable: never print it and never write it in a file.`,
    zipPowerShell: ["cd my-course", "tar.exe -a -cf ..\\my-course.zip *", "cd .."].join("\n"),
    zipUnix: ["cd my-course", "zip -r ../my-course.zip .", "cd .."].join("\n"),
    checkPowerShell: `curl.exe -sS -X POST ${site}${COURSE_FORMAT_CHECK_PATH} -H "content-type: application/zip" --data-binary "@my-course.zip"`,
    checkUnix: `curl -sS -X POST ${site}${COURSE_FORMAT_CHECK_PATH} -H 'content-type: application/zip' --data-binary @my-course.zip`,
    importPowerShell: `curl.exe -sS -X POST ${site}${COURSE_IMPORT_API_PATH} -H "Authorization: Bearer $env:${API_KEY_ENV}" -H "content-type: application/zip" --data-binary "@my-course.zip"`,
    importUnix: `curl -sS -X POST ${site}${COURSE_IMPORT_API_PATH} -H "Authorization: Bearer $${API_KEY_ENV}" -H 'content-type: application/zip' --data-binary @my-course.zip`,
    listPowerShell: `curl.exe -sS ${site}${COURSE_LIST_API_PATH} -H "Authorization: Bearer $env:${API_KEY_ENV}"`,
    listUnix: `curl -sS ${site}${COURSE_LIST_API_PATH} -H "Authorization: Bearer $${API_KEY_ENV}"`,
    replacePowerShell: `curl.exe -sS -X POST "${replaceUrl}" -H "Authorization: Bearer $env:${API_KEY_ENV}" -H "content-type: application/zip" --data-binary "@my-course.zip"`,
    replaceUnix: `curl -sS -X POST "${replaceUrl}" -H "Authorization: Bearer $${API_KEY_ENV}" -H 'content-type: application/zip' --data-binary @my-course.zip`,
    replaceUpdatePowerShell: `curl.exe -sS -X POST "${replaceUpdateUrl}" -H "Authorization: Bearer $env:${API_KEY_ENV}" -H "content-type: application/zip" --data-binary "@my-course.zip"`,
    replaceUpdateUnix: `curl -sS -X POST "${replaceUpdateUrl}" -H "Authorization: Bearer $${API_KEY_ENV}" -H 'content-type: application/zip' --data-binary @my-course.zip`,
  };
}

/** The common answers, in plain words. */
export const GUIDE_ANSWERS = [
  { status: "401", means: "The key is wrong, has expired or was revoked.", todo: "Make a new key on the API keys page." },
  { status: "403", means: "The key is not allowed to do this. Most often it was made without “Replace drafts”. It also happens when you are no longer an author.", todo: "Make a new key with the Replace drafts option. If you are no longer an author, ask the site owner." },
  { status: "409", means: "The course changed since your version, or it has a private update and you did not send its updateId.", todo: "List your courses (step 4). If editedOnSite is true, someone edited the course on the site, and a replace deletes those edits. If it is false or null, send again with the version and updateId from the list. Do not guess a version." },
  { status: "429", means: `Too many calls. A key can make ${API_KEY_CALLS_PER_HOUR} calls, then it must rest for an hour. One connection can make ${API_CALLS_PER_MINUTE} calls a minute.`, todo: "Wait. The answer says how many seconds (the retry-after header)." },
] as const;
