import { expect, test } from "./fixtures";
import type { Browser, Page } from "@playwright/test";
import { rpcAs, seedLearner } from "./author-helpers";
import { collectProblems, HOST, publishExamCourse, signIn } from "./exam-helpers";

// M12's "done when" on the built Worker: two accounts earn points and appear on both boards in the right order (a tie
// goes to the one who scored first); one hides and is gone on the next load; a learner reports a nickname, the author
// resets it on /admin/reports and the board shows the new Learner#### nickname; a visitor sees the weekly board with
// "Join this week" and no place card; My learning shows points, the streak and the first lesson badge.
// A finished lesson pays 5 and the first streak day 5 more, so each learner has 10 points.
// The e2e database is shared by every spec, so the checks compare the places of these learners, not exact ranks. The
// tie order is read from each learner's own rank (not capped at 50); the board checks need these learners in the top
// 50, so that is checked first with a message that says why, should the suite one day add enough scoring learners.

const PASSWORD = "learner password long enough";

interface LearnerSessionOptions {
  browser: Browser;
  email: string;
}

async function learnerSession(options: LearnerSessionOptions) {
  const { browser, email } = options;
  await seedLearner({ email, password: PASSWORD });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${HOST}/sign-in`);
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname !== "/sign-in");
  const nickname = (await rpcAs({ page, origin: HOST }).profile.get()).nickname;
  return { page, nickname };
}

interface BoardOrderOptions {
  page: Page;
  testId: string;
}

/** Nicknames in the order of a board's rows (the page must show that board). */
async function boardOrder(options: BoardOrderOptions) {
  const { page, testId } = options;
  await expect(page.getByTestId(testId)).toBeVisible();
  const rows = await page.getByTestId(`${testId}-row`).allTextContents();
  return rows.map((text) => /Learner\d{4}/.exec(text)?.[0] ?? text);
}

/** Each learner's own rank on both boards, from the server (null when not ranked). */
async function ranks(page: Page) {
  const rpc = rpcAs({ page, origin: HOST });
  const [weekly, allTime] = await Promise.all([rpc.leaderboard.weekly(), rpc.leaderboard.allTime()]);
  return { weekly: weekly.me?.rank ?? null, allTime: allTime.me?.rank ?? null };
}

const TOP_50 = "this spec needs its learners in the weekly top 50, and the shared e2e database now has too many learners with points this week";

async function openAllTime(page: Page) {
  await page.getByRole("tab", { name: "All-time" }).click();
}

test("done when: the boards order two learners (a tie goes to the first), a hidden learner is gone, a reset nickname shows on the board, a visitor joins, My learning shows points", async ({ page, goto, browser }) => {
  test.setTimeout(240_000);
  const suffix = `l${Date.now().toString(36)}`;
  const course = await publishExamCourse({ page, goto, suffix });
  const [firstLesson] = course.lessonIds as [string, string];

  const first = await learnerSession({ browser, email: `board-first-${suffix}@example.com` });
  const second = await learnerSession({ browser, email: `board-second-${suffix}@example.com` });
  const third = await learnerSession({ browser, email: `board-third-${suffix}@example.com` });
  const problems = collectProblems(first.page);

  await test.step("two learners score the same, the first one to score ranks higher", async () => {
    await rpcAs({ page: first.page, origin: HOST }).progress.completeDocument({ lessonId: firstLesson });
    await rpcAs({ page: second.page, origin: HOST }).progress.completeDocument({ lessonId: firstLesson });
    await rpcAs({ page: third.page, origin: HOST }).progress.completeDocument({ lessonId: firstLesson });

    const [firstRanks, secondRanks, thirdRanks] = await Promise.all([ranks(first.page), ranks(second.page), ranks(third.page)]);
    expect(firstRanks.weekly).not.toBeNull();
    expect(firstRanks.allTime).not.toBeNull();
    expect(firstRanks.weekly!).toBeLessThan(secondRanks.weekly!);
    expect(firstRanks.allTime!).toBeLessThan(secondRanks.allTime!);
    expect(thirdRanks.weekly ?? Infinity, TOP_50).toBeLessThanOrEqual(50);

    await first.page.goto(`${HOST}/leaderboard`);
    const weekly = await boardOrder({ page: first.page, testId: "board-weekly" });
    expect(weekly.indexOf(first.nickname)).toBeGreaterThanOrEqual(0);
    expect(weekly.indexOf(first.nickname)).toBeLessThan(weekly.indexOf(second.nickname));
    await expect(first.page.getByTestId("board-weekly-row").filter({ hasText: first.nickname })).toHaveAttribute("data-me", "true");
    await expect(first.page.getByTestId("place-rank")).toContainText("10 points");

    await openAllTime(first.page);
    const allTime = await boardOrder({ page: first.page, testId: "board-all-time" });
    expect(allTime.indexOf(first.nickname)).toBeGreaterThanOrEqual(0);
    expect(allTime.indexOf(first.nickname)).toBeLessThan(allTime.indexOf(second.nickname));
    await expect(first.page.getByTestId("place-rank")).toBeVisible();
  });

  await test.step("a visitor sees the weekly board and Join this week, with no place card or report button", async () => {
    const visitorContext = await browser.newContext();
    const visitor = await visitorContext.newPage();
    const visitorProblems = collectProblems(visitor);
    await visitor.goto(`${HOST}/leaderboard`);
    const weekly = await boardOrder({ page: visitor, testId: "board-weekly" });
    expect(weekly).toContain(first.nickname);
    await expect(visitor.getByTestId("join-week")).toBeVisible();
    await expect(visitor.getByTestId("join-week")).toHaveAttribute("href", /^\/sign-up\?returnTo=%2Fleaderboard$/);
    await expect(visitor.getByTestId("place-card")).toHaveCount(0);
    await expect(visitor.getByTestId("board-report")).toHaveCount(0);
    await expect(visitor.getByTestId("last-week")).toBeVisible();
    expect(visitorProblems).toEqual([]);
    await visitorContext.close();
  });

  await test.step("My learning shows points, the streak and the first lesson badge", async () => {
    await first.page.goto(`${HOST}/my-learning`);
    await expect(first.page.getByTestId("points-total")).toHaveText("10");
    await expect(first.page.getByTestId("points-week")).toHaveText("10");
    await expect(first.page.getByTestId("points-streak")).toHaveText("1 day");
    await expect(first.page.getByTestId("badge-first_lesson")).toBeVisible();
    await expect(first.page.getByTestId("points-unverified")).toHaveCount(0);
  });

  await test.step("a learner reports a nickname, the admin resets it, the board shows the new one", async () => {
    await first.page.goto(`${HOST}/leaderboard`);
    const row = first.page.getByTestId("board-weekly-row").filter({ hasText: third.nickname });
    await expect(row.getByTestId("board-report")).toBeVisible();
    // Never your own row.
    await expect(first.page.getByTestId("board-weekly-row").filter({ hasText: first.nickname }).getByTestId("board-report")).toHaveCount(0);
    await row.getByTestId("board-report").click();
    await expect(first.page.getByTestId("report-nickname")).toHaveText(third.nickname);
    await first.page.getByTestId("report-confirm").click();
    await expect(row.getByTestId("board-report")).toHaveText("Reported");

    // A second learner reports the same nickname: one decision will close both reports.
    await second.page.goto(`${HOST}/leaderboard`);
    const secondRow = second.page.getByTestId("board-weekly-row").filter({ hasText: third.nickname });
    await secondRow.getByTestId("board-report").click();
    await second.page.getByTestId("report-confirm").click();
    await expect(secondRow.getByTestId("board-report")).toHaveText("Reported");

    await page.goto(`${HOST}/admin/reports?tab=nicknames`);
    const queued = page.getByTestId(`report-${third.nickname}`);
    await expect(queued).toContainText("2 reports");
    await queued.getByTestId("report-reset").click();
    // A reset can't be undone, so the page asks first, naming the nickname.
    await expect(page.getByTestId("reset-nickname")).toHaveText(third.nickname);
    await page.getByTestId("reset-confirm").click();
    const decision = page.getByTestId("report-decisions");
    await expect(decision).toContainText(`Reset: ${third.nickname} is now Learner`);
    await expect(decision).toContainText("2 reports closed");
    await expect(page.getByTestId(`report-${third.nickname}`)).toHaveCount(0);
    const newNickname = (await rpcAs({ page: third.page, origin: HOST }).profile.get()).nickname;
    expect(newNickname).toMatch(/^Learner\d{4}$/);
    expect(newNickname).not.toBe(third.nickname);

    await first.page.goto(`${HOST}/leaderboard`);
    const weekly = await boardOrder({ page: first.page, testId: "board-weekly" });
    expect(weekly).toContain(newNickname);
    expect(weekly).not.toContain(third.nickname);
  });

  await test.step("a learner who hides is gone from both boards on the next load", async () => {
    const profile = await rpcAs({ page: second.page, origin: HOST }).profile.get();
    await rpcAs({ page: second.page, origin: HOST }).profile.update({ expectedVersion: profile.version, hideFromLeaderboard: true });

    await first.page.goto(`${HOST}/leaderboard`);
    expect(await boardOrder({ page: first.page, testId: "board-weekly" })).not.toContain(second.nickname);
    await openAllTime(first.page);
    expect(await boardOrder({ page: first.page, testId: "board-all-time" })).not.toContain(second.nickname);

    await second.page.goto(`${HOST}/leaderboard`);
    await expect(second.page.getByTestId("place-hidden")).toBeVisible();
    await expect(second.page.getByTestId("place-hidden").locator("xpath=..").getByRole("link", { name: "Change in settings" })).toHaveAttribute("href", "/settings");
  });

  expect(problems).toEqual([]);
});

test("an unavailable weekly board can be retried while the all-time board stays available", async ({ page, goto }) => {
  const pendingWeekly = Promise.withResolvers<undefined>();
  let weeklyRequests = 0;
  await page.route((url) => url.pathname === "/rpc/leaderboard/weekly", async (route) => {
    weeklyRequests += 1;
    if (weeklyRequests === 1) {
      await pendingWeekly.promise;
      await route.fulfill({ status: 503, json: {} });
      return;
    }
    await route.fulfill({
      json: {
        json: {
          weekStart: "2026-12-14",
          entries: [],
          me: null,
          lastWeek: { weekStart: "2026-12-07", entries: [] },
        },
      },
    });
  });
  await page.route((url) => url.pathname === "/rpc/leaderboard/allTime", async (route) => {
    await route.fulfill({ json: { json: { entries: [], me: null } } });
  });

  try {
    await goto("/leaderboard", { waitUntil: "hydration" });
    await expect(page.getByTestId("board-loading")).toBeVisible();
    await expect(page.getByTestId("board-weekly-empty")).toHaveCount(0);
    await openAllTime(page);
    await expect(page.getByTestId("board-all-time-empty")).toHaveText(/No rankings yet/);
  } finally {
    pendingWeekly.resolve(undefined);
  }

  await page.getByRole("tab", { name: "Weekly", exact: true }).click();
  const error = page.getByTestId("board-error");
  await expect(error).toContainText("Couldn’t load the weekly leaderboard");
  await expect(error.locator("svg circle")).toBeVisible();
  await expect(page.getByTestId("board-weekly-empty")).toHaveCount(0);
  await page.getByTestId("board-retry").click();
  await expect(page.getByTestId("board-weekly-empty").locator("svg path")).toBeVisible();
  await expect(page.getByTestId("board-last-week-empty")).toHaveText("No rankings last week");
  expect(weeklyRequests).toBe(2);
});
