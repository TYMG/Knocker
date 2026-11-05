import { expect, test as base, type Page } from '@playwright/test';

/**
 * Use this `test` in every scenario. It fails a scenario if the page throws an error or logs
 * one to the console, even when everything on screen looked right.
 */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
      });
      await use(problems);
      expect(problems, 'the page reported errors').toEqual([]);
    },
    { auto: true }
  ]
});

export { expect };

export type Viewer = 'Visitor' | 'Team' | 'Admin';

/**
 * Opens a page as a visitor, as the team Left & Right, or as the admin. Every scenario starts
 * from the same story: 8:12 PM, week 5, 48 minutes left (see src/sample/README.md).
 */
export async function open(page: Page, path: string, as: Viewer = 'Visitor', options: { drPopups?: boolean } = {}) {
  // The Love Dr.'s pop-up would sit on top of the page and get in the way of every scenario, so
  // it is switched off unless a scenario asks for it with { drPopups: true }.
  if (!options.drPopups) await page.addInitScript(() => window.localStorage.setItem('sfi-dr-popups', '0'));
  await page.goto('/tour');
  if (as !== 'Visitor') await page.getByRole('group', { name: 'View the app as' }).getByRole('button', { name: as, exact: true }).click();
  await go(page, path);
}

/** Switches who you are part way through a scenario, keeping everything done so far. */
export async function become(page: Page, as: Viewer) {
  const button = page.getByRole('group', { name: 'View the app as' }).getByRole('button', { name: as, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/** Goes to another page, keeping who you are and everything done so far in the scenario. */
export async function go(page: Page, path: string) {
  await page.goto(path);
  // Attached, not visible: an open dialog (the ? help, Doctor's orders) hides the page behind it
  // from screen readers, which also hides it from getByRole.
  await expect(page.locator('main')).toBeAttached();
}

/** Team home has three tabs; the Love Dr. lives on "Doc". */
export async function docTab(page: Page) {
  await page.getByRole('tab', { name: 'Doc' }).click();
}

export interface Standing {
  team: string;
  rank: number;
  points: number;
}

/** Reads a standings table top to bottom. `nth` picks the table when a page has more than one. */
export async function standings(page: Page): Promise<Standing[]> {
  const rows = page.getByTestId('standing-row');
  await expect(rows.first()).toBeVisible();
  return rows.evaluateAll((els) => els.map((el) => ({ team: el.getAttribute('data-team')!, rank: Number(el.getAttribute('data-rank')), points: Number(el.getAttribute('data-points')) })));
}

/** One team's row from a standings table, or undefined if it is not showing. */
export async function standingOf(page: Page, team: string): Promise<Standing | undefined> {
  return (await standings(page)).find((r) => r.team === team);
}

/** The page must fit the screen's width: sideways scrolling on a phone is always a bug. */
export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'the page is wider than the screen').toBeLessThanOrEqual(1);
}

/** Shows every team in Tonight's points (the list starts with the top 6). */
export async function showAllTeams(page: Page) {
  const more = page.getByRole('button', { name: /Show all \d+ teams/ });
  if (await more.count()) await more.click();
}

/**
 * Scores only through a line (Nov 5): puts your team at the front of a machine's line with its
 * turn started, as if you signed up, waited and tapped We started. Then opens `path`.
 */
export async function myTurnOn(page: Page, machineId: string, path = '/submit') {
  await page.evaluate((m) => {
    const key = 'sfi-sample-v8';
    const s = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (!s) throw new Error('No sample saved yet: open as Team first');
    const me = s.myTeamId || 'left-and-right';
    for (const l of s.lines) l.teamIds = l.teamIds.filter((t: string) => t !== me);
    let line = s.lines.find((l: { machineId: string }) => l.machineId === m);
    if (!line) { line = { machineId: m, teamIds: [], joinedAt: {}, notify: [] }; s.lines.push(line); }
    line.teamIds = [me, ...line.teamIds];
    line.joinedAt[me] = s.now;
    line.upTeamId = me; line.started = true; line.startedAt = Date.now() - 8 * 60_000;
    sessionStorage.setItem(key, JSON.stringify(s));
  }, machineId);
  await go(page, path);
}
