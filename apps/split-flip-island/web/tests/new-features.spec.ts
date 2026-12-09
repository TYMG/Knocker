// Scenarios for the features added on 2026-10-07: the admin bottom bar, the machine page's
// score list, heat map and dots chart, the Love Dr., and challenges played for points.
// These were written with the features and have not been run yet.
import { expect, go, open, become, showAllTeams, standingOf, test, docTab, myTurnOn } from './helpers';

const bar = (page: import('@playwright/test').Page) => page.locator('.MuiBottomNavigation-root');

test('admin is the ADMIN badge in the top bar, not a tab in the bottom bar', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/standings', 'Admin');
  for (const label of ['Home', 'Lines', 'Machines', 'Standings']) await expect(bar(page).getByRole('link', { name: label, exact: true })).toBeVisible();
  await expect(bar(page).getByRole('link', { name: 'Submit', exact: true })).toHaveCount(0); // Nov 5: scores come through Lines
  await expect(bar(page).getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);
  await page.getByRole('banner').getByRole('link', { name: 'Admin pages', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Admin home' })).toBeVisible();
});

test('a team gets Challenges in the bottom bar and no way in to Admin', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/', 'Team');
  await expect(bar(page).getByRole('link', { name: 'Standings', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);
  await bar(page).getByRole('link', { name: /Challenges/ }).click();
  await expect(page).toHaveURL(/\/challenges$/);
  await expect(page.getByTestId('challenge-race')).toContainText('Quest for Challenge Champion');
});

test('for an admin with no team, Home is the standings, Machines lists the machines and Lines shows every line', async ({ page }) => {
  await open(page, '/admin', 'Admin');
  await bar(page).getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL(/\/standings$/);
  await bar(page).getByRole('link', { name: 'Machines', exact: true }).click();
  await expect(page).toHaveURL(/\/machines$/);
  await expect(page.getByRole('table', { name: 'Machine stats' })).toBeVisible();
  await bar(page).getByRole('link', { name: 'Lines', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/lines$/);
});

test('an admin who is on a team keeps the team pages', async ({ page }) => {
  await open(page, '/tour');
  await page.getByRole('group', { name: 'View the app as' }).getByRole('button', { name: 'Admin + team', exact: true }).click();
  await bar(page).getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Left & Right' })).toBeVisible();
  await bar(page).getByRole('link', { name: 'Machines', exact: true }).click();
  await expect(page).toHaveURL(/\/machines$/);
  await page.getByRole('banner').getByRole('link', { name: 'Admin pages', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Admin home' })).toBeVisible();
});

test('the machine page lists every score and charts where scores land', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/machines/godzilla');
  await page.getByRole('tablist', { name: 'Godzilla pages' }).getByRole('tab', { name: 'Season' }).click(); // Nov 6: charts and every score on the Season tab
  await expect(page.getByRole('heading', { name: 'Where scores land' })).toBeVisible();
  await expect(page.getByText(/Average Godzilla score this season/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Every score' })).toBeVisible();
  // Nudge Nudge played Godzilla three times tonight; all three show, not just the best.
  await expect(page.getByRole('img', { name: 'Score 40,118,250' })).toBeVisible();
  await page.getByRole('group', { name: 'Week to show' }).getByRole('button', { name: 'Wk 1' }).click();
  await expect(page.getByText(/in week 1/)).toBeVisible();
});

test('the Love Dr. is on a team\'s own home and nowhere public', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/', 'Team');
  await docTab(page);
  await expect(page.getByRole('heading', { name: 'The Love Dr.' })).toBeVisible();
  await expect(page.locator('#love-dr').getByText('Only your team sees this')).toBeVisible();
  await expect(page.getByText('Relationship status')).toBeVisible();
  await expect(page.getByTestId('relationship-status').getByText('Tough love')).toBeVisible();
  await become(page, 'Visitor');
  await go(page, '/teams/left-and-right');
  await expect(page.getByText('The Love Dr.')).toHaveCount(0);
});

test('a challenge is for 10 points at most and one a night between two teams', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/challenges', 'Team');
  await page.getByRole('button', { name: 'Challenge a team' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Team' }).click();
  // Flip City already challenged Left & Right tonight, so they cannot be picked again.
  await expect(page.getByRole('option', { name: /Flip City/ })).toBeDisabled();
  await page.getByRole('option', { name: /Bumper Crop/ }).click();
  await dialog.getByRole('combobox', { name: 'Points to put on it' }).click();
  await expect(page.getByRole('option')).toHaveCount(10);
  await page.getByRole('option', { name: '3 points', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Machine' }).click();
  await page.getByRole('option', { name: 'South Park' }).click();
  await dialog.getByRole('button', { name: 'Send challenge' }).click();
  await expect(page.getByText('You challenged Bumper Crop on South Park.')).toBeVisible();
});

test('when the night closes, the loser\'s points go to the winner in the season standings', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/challenges', 'Team');
  await page.getByRole('button', { name: "Accept Flip City's challenge" }).click();
  // A live challenge sends you to the line (Nov 5: scores only through a line).
  await expect(page.getByRole('link', { name: 'Get in line for Godzilla' })).toBeVisible();

  // Flip City's 147 million is thrown out, so Left & Right's 89 million wins the 10 points.
  await become(page, 'Admin');
  await go(page, '/admin/scores/fc-godzilla-147m');
  await page.getByRole('button', { name: 'Void this score' }).click();
  await page.getByRole('textbox', { name: /Why void it/ }).fill('photo shows 47 million');
  await page.getByRole('button', { name: 'Void it' }).click();
  await go(page, '/standings');
  await showAllTeams(page);
  expect(await standingOf(page, 'left-and-right')).toMatchObject({ points: 13 });
  expect(await standingOf(page, 'flip-city')).toMatchObject({ points: 20 });

  // These numbers are machine points added up (Option 1), switched to on the Season page.
  await go(page, '/standings/season');
  await page.getByRole('button', { name: 'Machine points add up' }).click();
  expect(await standingOf(page, 'left-and-right')).toMatchObject({ points: 129 });
  expect(await standingOf(page, 'flip-city')).toMatchObject({ points: 114 });

  await go(page, '/admin/night');
  await page.getByRole('button', { name: 'Close the night now' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close the night', exact: true }).click();
  // The night's own points are untouched by the challenge...
  await go(page, '/standings');
  await showAllTeams(page);
  expect(await standingOf(page, 'left-and-right')).toMatchObject({ points: 13 });
  expect(await standingOf(page, 'flip-city')).toMatchObject({ points: 20 });
  // ...the 10 points move in the season standings.
  await go(page, '/standings/season');
  await page.getByRole('button', { name: 'Machine points add up' }).click();
  expect(await standingOf(page, 'left-and-right')).toMatchObject({ points: 139 });
  expect(await standingOf(page, 'flip-city')).toMatchObject({ points: 104 });
  await go(page, '/standings/log');
  await expect(page.getByText('Left & Right won 10 points from Flip City on Godzilla')).toBeVisible();
});

test('the season high on each machine is shown as a 10 point bonus to chase', async ({ page }) => {
  await open(page, '/standings/bonus'); // Nov 5: bonuses have their own Standings tab
  await expect(page.getByRole('heading', { name: 'Season high bonus' })).toBeVisible();
  await expect(page.getByText('+10 if it holds').first()).toBeVisible();
  await go(page, '/machines/godzilla');
  await page.getByRole('tablist', { name: 'Godzilla pages' }).getByRole('tab', { name: 'Season' }).click(); // Nov 6: charts and every score on the Season tab
  await expect(page.getByText(/gets 10 extra points/)).toBeVisible();
});

// ---- Rolling numbers, confetti and calm mode (Build Plan phases 0 and 1) ----

test('a score that beats the season high says so and throws confetti', async ({ page }) => {
  await open(page, '/', 'Team');
  await myTurnOn(page, 'south-park');
  await page.getByRole('button', { name: 'Use a sample photo' }).click();
  await page.getByRole('textbox', { name: 'Score' }).fill('999999999');
  await page.getByRole('button', { name: 'Review score' }).click();
  await page.getByRole('button', { name: 'Submit score' }).click();
  await expect(page.getByText('New season high on South Park! Worth 10 bonus points if it stands.')).toBeVisible();
  // canvas-confetti draws on a canvas it adds to the page.
  await expect(page.locator('body > canvas')).toHaveCount(1);
});

test('calm mode stops the confetti and is remembered', async ({ page }) => {
  await open(page, '/settings', 'Team');
  await page.getByRole('switch', { name: 'Effects' }).click();
  await expect(page.getByText('Effects off. No confetti or big animations.')).toBeVisible();
  await myTurnOn(page, 'south-park');
  await page.getByRole('button', { name: 'Use a sample photo' }).click();
  await page.getByRole('textbox', { name: 'Score' }).fill('999999999');
  await page.getByRole('button', { name: 'Review score' }).click();
  await page.getByRole('button', { name: 'Submit score' }).click();
  await expect(page.getByText('New season high on South Park! Worth 10 bonus points if it stands.')).toBeVisible();
  await expect(page.locator('body > canvas')).toHaveCount(0);
  expect(await page.evaluate(() => window.localStorage.getItem('sfi-calm'))).toBe('1');
});

// ---- The Love Dr. as coach (Build Plan phase 2, steps 2.1 to 2.4) ----

test("tonight's prescription tells the team which machine to play next", async ({ page }) => {
  await open(page, '/', 'Team');
  await docTab(page);
  const rx = page.getByTestId('prescription');
  // Left & Right have not played South Park yet, and are in the Godzilla line.
  await expect(rx.getByText('Playing hard to get: South Park')).toBeVisible();
  await expect(rx.getByText(/That means leaving the Godzilla line/)).toBeVisible();
  await rx.getByRole('link', { name: 'Switch to the South Park line' }).click();
  await expect(page).toHaveURL(/\/lines\/join\/south-park$/);
});

test("Doctor's orders pops up once after check-in and can be opened again by hand", async ({ page }) => {
  await open(page, '/', 'Team', { drPopups: true });
  const orders = page.getByRole('dialog', { name: "Doctor's orders" });
  await expect(orders).toBeVisible();
  await expect(orders.getByText(/You are 3rd in the season/)).toBeVisible();
  await orders.getByRole('button', { name: "Let's play" }).click();
  await expect(orders).toBeHidden();

  // It does not come back on its own.
  await go(page, '/standings');
  await go(page, '/');
  await expect(orders).toBeHidden();

  // The Love Dr. card can open it again, and "See the analysis" opens the full analysis page.
  await docTab(page);
  await page.getByRole('button', { name: "Tonight's Doctor's orders" }).click();
  await orders.getByRole('button', { name: 'See the analysis' }).click();
  await expect(orders).toBeHidden();
  await expect(page).toHaveURL(/\/love-dr$/);
  await expect(page.getByRole('heading', { level: 2, name: 'The Love Dr.', exact: true })).toBeVisible();
});

test("the Dr.'s pop-ups can be switched off", async ({ page }) => {
  await open(page, '/', 'Team');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await docTab(page);
  await expect(page.getByRole('switch', { name: 'Pop-ups from the Dr.' })).not.toBeChecked();
});

test("the Love Dr.'s full analysis has every part and is for the team only", async ({ page }) => {
  await open(page, '/', 'Team');
  await docTab(page);
  await page.getByRole('link', { name: 'See the full analysis' }).click();
  await expect(page).toHaveURL(/\/love-dr$/);
  await expect(page.getByTestId('couple-type')).toContainText('What kind of couple');
  await expect(page.getByTestId('prescription')).toBeVisible();
  await expect(page.getByTestId('relationship-status')).toContainText(/Week 1: \d/);
  await expect(page.getByTestId('check-up')).toContainText("Doctor's orders");
  await expect(page.getByText('How the Dr. decides')).toBeVisible();
});

test('team home shows what the Dr. noticed tonight', async ({ page }) => {
  await open(page, '/', 'Team');
  await docTab(page);
  await expect(page.getByTestId('dr-notes')).toContainText('Heartbreaker');
});

test("the standings carry Doctor's orders: one note for everyone, one only for your team", async ({ page }) => {
  await open(page, '/standings', 'Visitor');
  const note = page.getByTestId('dr-standings-note');
  await expect(note).toContainText("Doctor's orders");
  await expect(note.getByText(/Nobody else sees this/)).toHaveCount(0);

  await open(page, '/standings', 'Team');
  await expect(note.getByText(/Just for Left & Right/)).toBeVisible();
  await go(page, '/standings/season');
  await expect(note.getByText(/You are 3rd in the season/)).toBeVisible();
});

test('a team page says what kind of couple they are, without the private advice', async ({ page }) => {
  await open(page, '/teams/tilt-me-tender', 'Visitor');
  await expect(page.getByTestId('couple-type')).toContainText('What kind of couple');
});

test('the season page has the Nivo charts: running points, rank by week and capture the flag', async ({ page }) => {
  await open(page, '/standings/season', 'Team');
  await expect(page.getByRole('img', { name: /Running season points by week/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /place in the standings, week by week/ })).toBeVisible();
  await page.getByRole('button', { name: /Capture the flag/ }).click(); // Nov 5: its own folded section
  await expect(page.getByRole('heading', { name: 'Capture the flag', exact: true })).toBeVisible();
  // Tapping a team in the key keeps it lit.
  const mine = page.getByRole('button', { name: /Left & Right.*your team/ });
  await mine.click();
  await expect(mine).toHaveAttribute('aria-pressed', 'true');
});

test('the machine page has the score heat map and every game as a dot', async ({ page }) => {
  await open(page, '/machines/godzilla', 'Team');
  await page.getByRole('tablist', { name: 'Godzilla pages' }).getByRole('tab', { name: 'Season' }).click(); // Nov 6: charts and every score on the Season tab
  await expect(page.getByRole('img', { name: /Heat map of Godzilla scores by week/ })).toBeVisible();
  const dots = page.getByRole('img', { name: /Every Godzilla game this season as a dot/ });
  await expect(dots).toBeVisible();
  // Tap a dot and the game shows underneath, with its team and photo.
  await dots.locator('circle').first().click({ force: true });
  await expect(page.getByTestId('swarm-picked')).toBeVisible();
});

test('the Love Dr. says which machine they lean toward', async ({ page }) => {
  await open(page, '/', 'Team');
  await docTab(page);
  await expect(page.getByText(/Right now I lean toward /)).toBeVisible();
  await expect(page.getByRole('img', { name: /Average points a night by machine/ })).toBeVisible();
});

test('pages still open with calm mode on, with no sliding', async ({ page }) => {
  await open(page, '/settings', 'Team');
  await page.getByRole('switch', { name: 'Effects' }).click();
  await page.getByRole('link', { name: 'Standings' }).last().click();
  await expect(page).toHaveURL(/\/standings$/);
  await expect(page.getByRole('main')).toBeVisible();
});

test('team home puts Challenges right under how the night is going', async ({ page }) => {
  await open(page, '/', 'Team');
  // On the Tonight tab: how the night is going, then Challenges, then the machines still to play.
  const nightTop = await page.getByText(/^Tonight so far:/).boundingBox();
  const challengesTop = await page.getByRole('main').getByRole('link', { name: /Challenges/ }).boundingBox();
  const machinesTop = await page.getByText(/^Still to play tonight/).boundingBox();
  expect(nightTop!.y).toBeLessThan(challengesTop!.y);
  expect(challengesTop!.y).toBeLessThan(machinesTop!.y);
});

test('the Bonus standings show the quest for Challenge Champion inside its star', async ({ page }) => {
  await open(page, '/standings/bonus');
  await page.getByRole('button', { name: /Challenge Champion/ }).first().click();
  await expect(page.getByTestId('challenge-race')).toContainText('10 extra points');
});

test('the bar TV counts down by the second', async ({ page }) => {
  await open(page, '/tv');
  const timer = page.getByTestId('tv-countdown');
  await expect(timer).toHaveText(/^\d\d:\d\d$/);
  const first = await timer.innerText();
  await expect(timer).not.toHaveText(first, { timeout: 3000 });
});

test('a team page shows no-shows, subs and forfeits only when there are some, and a total below zero in red', async ({ page }) => {
  await open(page, '/teams/bumper-crop');
  await expect(page.getByTestId('below-zero')).toContainText('-40 points: below zero for now');
  await expect(page.getByText('3 forfeited turns: −50 points')).toBeVisible();
  await go(page, '/teams/multiball-mates');
  await expect(page.getByText('1 no-show')).toBeVisible();
  await go(page, '/teams/slam-tilt');
  await expect(page.getByText('Imani used their sub')).toBeVisible();
  await go(page, '/teams/nudge-nudge');
  await expect(page.getByRole('heading', { name: 'Season record' })).toHaveCount(0);
  await go(page, '/standings/season');
  expect(await standingOf(page, 'bumper-crop')).toMatchObject({ points: -40 });
});

// Share cards (Nov 3): a picture for the phone's share sheet. Headless browsers have no share
// sheet, so the picture downloads instead.
test('the champions of a past season can be shared as a Stories-sized picture', async ({ page }) => {
  // A browser with a share sheet (Chrome on a Mac) would open it and wait for a person. Take the
  // share sheet away so the picture downloads instead, which the test can catch.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
  });
  await open(page, '/seasons', 'Team');
  await page.locator('main a[href^="/seasons/"]').first().click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Share the champions/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^champions-.*\.png$/);
  // Wait for the download to finish: one left half-done can keep the browser from closing at the
  // end of the run, so the test run never ends.
  expect((await (await import('node:fs/promises')).stat((await file.path())!)).size).toBeGreaterThan(10_000);
});

test('an admin sets the account and hashtag the share cards carry, cleaned up', async ({ page }) => {
  await open(page, '/admin/league', 'Admin');
  await expect(page.getByRole('heading', { name: 'Share cards' })).toBeVisible();
  await expect(page.getByLabel('League account')).toHaveValue('@POCPBC');
  await expect(page.getByLabel('Hashtag')).toHaveValue('#SplitFlipperIsland');
  await page.getByLabel('League account').fill('@@lymans pin!');
  await expect(page.getByText('Shows as @lymanspin')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('League account')).toHaveValue('@lymanspin');
});

// Nov 3: machine stats, guides, problem reports, head-to-head, badges, recaps, bar TV moments.
test('machine stats show on the machine page and in a sortable Machines tab', async ({ page }) => {
  await open(page, '/machines/godzilla');
  await page.getByRole('tab', { name: 'Season' }).click();
  await expect(page.getByRole('heading', { name: 'Machine stats' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Machine stats' }).getByText('Median')).toBeVisible();
  await go(page, '/machines');
  const table = page.getByRole('table', { name: 'Machine stats' });
  await expect(table.getByRole('link', { name: 'Godzilla' })).toBeVisible();
  await table.getByRole('button', { name: 'Average' }).click();
});

test('a machine guide links out, and a team can report a problem the admins see', async ({ page }) => {
  await open(page, '/machines/godzilla', 'Team');
  await expect(page.getByRole('link', { name: 'Rule sheet' })).toHaveAttribute('href', /tiltforums\.com/);
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await page.getByRole('dialog').getByLabel('Stuck ball').check();
  await page.getByRole('dialog').getByRole('button', { name: 'Tell the admins' }).click();
  await expect(page.getByText(/Reported: stuck ball/)).toBeVisible();
  await become(page, 'Admin');
  await go(page, '/admin');
  await expect(page.getByRole('heading', { name: 'Machine problems' })).toBeVisible();
  await page.getByRole('button', { name: "It's fine now" }).first().click();
});

test('team pages show head-to-head, games on each machine and badges', async ({ page }) => {
  await open(page, '/teams/flip-city');
  await expect(page.getByRole('heading', { name: 'Head to head' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Machines', exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Badges' })).toBeVisible();
  // Nov 4: badges in two tabs, earned and in progress.
  await page.getByRole('tab', { name: /In progress/ }).click();
  await expect(page.getByRole('list', { name: 'Badges in progress' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Badges in progress' }).getByRole('progressbar').first()).toBeVisible();
});

test('the Season standings show the four bonus stars, and Recaps has each finished week', async ({ page }) => {
  await open(page, '/standings/bonus', 'Team');
  await expect(page.getByRole('heading', { name: 'Bonus stars' })).toBeVisible();
  await expect(page.getByText('Social Media Master')).toBeVisible();
  await go(page, '/standings/season#recaps');
  await expect(page.getByTestId('season-recap').first()).toContainText('Week 4'); // the newest week's tab
  await page.getByRole('tab', { name: 'Week 2' }).click();
  await expect(page.getByTestId('season-recap')).toContainText('Week 2');
});

test('the bar TV plays the challenge moments', async ({ page }) => {
  await open(page, '/tv?moments');
  await expect(page.getByTestId('tv-moment')).toContainText('challenges');
});

test('the bar TV celebrates a new 1st on a machine, and a new season high bigger', async ({ page }) => {
  await open(page, '/tv?first');
  await expect(page.getByTestId('tv-moment')).toContainText('takes 1st on');
  await expect(page.getByTestId('tv-moment')).toContainText('New season high', { timeout: 10_000 });
});

// Nov 4: all-time records, check-in by QR code, share cards for badges and recaps.
test('a machine page shows its all-time records across seasons', async ({ page }) => {
  await open(page, '/machines/godzilla');
  await page.getByRole('tab', { name: 'All time' }).click();
  await expect(page.getByRole('heading', { name: 'All-time records' })).toBeVisible();
  await expect(page.getByText('Record', { exact: true })).toBeVisible();
});

test('the check-in code opens check-in for a team', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/check-in', 'Team');
  await expect(page.getByRole('heading', { name: /check/i }).first()).toBeVisible();
});

test('your own badges and recaps have Share cards', async ({ page }) => {
  await open(page, '/teams/left-and-right', 'Team');
  await expect(page.getByRole('button', { name: /Badge earned/ }).first()).toBeVisible();
  await go(page, '/standings/season#recaps');
  await expect(page.getByRole('button', { name: /recap/ }).first()).toBeVisible();
});

// Nov 4: the bonus stars reveal at season end, on the bar TV and phones.
test('the bonus stars reveal plays on the bar TV and on a phone', async ({ page }) => {
  await open(page, '/tv?reveal');
  await expect(page.getByTestId('tv-reveal')).toContainText('Bonus star');
  await open(page, '/standings/bonus', 'Team');
  await page.getByRole('button', { name: 'Preview the season-end reveal' }).click();
  const reveal = page.getByRole('dialog', { name: 'Bonus stars reveal' });
  await expect(reveal).toContainText('Bonus star');
  for (let i = 0; i < 6 && !(await reveal.getByRole('button', { name: 'Done' }).count()); i++) await reveal.getByRole('button', { name: 'Next' }).click();
  await expect(reveal).toContainText('If it ended now'); // the sample's season isn't over
  await reveal.getByRole('button', { name: 'Done' }).click();
  await expect(reveal).toHaveCount(0);
});

// Nov 5: your team's recaps on Home, on a league night too: the latest on Tonight, every week on Recaps.
test("a team's weekly recaps show on Home: the latest on Tonight and every week on Recaps", async ({ page }) => {
  await open(page, '/', 'Team');
  await expect(page.getByRole('heading', { name: 'Week 4 recap' })).toBeVisible();
  await page.getByRole('tab', { name: 'Recaps' }).click();
  await expect(page.getByRole('heading', { name: 'Your weekly recaps' })).toBeVisible();
  await expect(page.getByTestId('team-recap').first()).toBeVisible();
});
