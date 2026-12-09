// What a team does on league night. You are Left & Right: 7th tonight with 12 points,
// South Park still to play, 3rd in line for Godzilla.
import { become, expect, go, myTurnOn, open, showAllTeams, standingOf, test } from './helpers';

test('posting a score moves the team up the standings', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/standings', 'Team');
  await showAllTeams(page);
  expect(await standingOf(page, 'left-and-right')).toMatchObject({ rank: 7, points: 12 });

  await myTurnOn(page, 'south-park');
  await page.getByRole('group', { name: 'Machine' }).getByText('South Park').click();
  await page.getByRole('button', { name: 'Use a sample photo' }).click();
  await page.getByRole('textbox', { name: 'Score' }).fill('24680130');
  await page.getByRole('button', { name: 'Review score' }).click();

  // The review step shows the number back before anything is posted.
  await expect(page.getByRole('heading', { name: 'Is this right?' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Score 24,680,130' })).toBeVisible();
  await page.getByRole('button', { name: 'Submit score' }).click();

  await expect(page).toHaveURL(/\/standings$/);
  await showAllTeams(page);
  expect(await standingOf(page, 'left-and-right')).toMatchObject({ rank: 5, points: 17 });

  // Home agrees, and South Park is no longer waiting to be played.
  await go(page, '/');
  await expect(page.getByText('5th of 10, 17 points')).toBeVisible();
  await expect(page.getByText('Every machine played. Go again to beat your best.')).toBeVisible();
  await expect(page.getByText('You moved up to 5th tonight.')).toBeVisible();
});

test('"Fix it" on the review step goes back with nothing lost', async ({ page }) => {
  await open(page, '/', 'Team');
  await myTurnOn(page, 'south-park');
  await page.getByRole('button', { name: 'Use a sample photo' }).click();
  await page.getByRole('textbox', { name: 'Score' }).fill('1234567');
  await page.getByRole('button', { name: 'Review score' }).click();
  await page.getByRole('button', { name: 'Fix it' }).click();
  await expect(page.getByRole('textbox', { name: 'Score' })).toHaveValue('1,234,567');
  await expect(page.getByRole('button', { name: 'Review score' })).toBeEnabled();
});

test('a score cannot be reviewed until it has a machine, a photo and a number', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/', 'Team');
  await myTurnOn(page, 'south-park');
  const review = page.getByRole('button', { name: 'Review score' });
  await expect(review).toBeDisabled();
  await page.getByRole('group', { name: 'Machine' }).getByText('South Park').click();
  await page.getByRole('textbox', { name: 'Score' }).fill('5000000');
  await expect(review).toBeDisabled(); // still no photo
  await page.getByRole('button', { name: 'Use a sample photo' }).click();
  await expect(review).toBeEnabled();
});

test('a team can leave its line and sign up for another one', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/lines', 'Team');
  await expect(page.getByText('You are 3rd in line for Godzilla')).toBeVisible();

  await page.getByRole('button', { name: 'Leave this line' }).click();
  await expect(page.getByText('You are not in a line')).toBeVisible();

  await page.getByRole('link', { name: 'Sign up for Pulp Fiction' }).click();
  await expect(page).toHaveURL(/\/lines\/join\/pulp-fiction$/);
  await expect(page.getByText('You will be next')).toBeVisible();
  await page.getByRole('button', { name: 'Sign up for Pulp Fiction' }).click();

  await expect(page).toHaveURL(/\/lines$/);
  await expect(page.getByText('You are next on Pulp Fiction')).toBeVisible();
});

test('posting a score on a machine takes the team out of that machine\'s line', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/', 'Team');
  await myTurnOn(page, 'godzilla');
  await page.getByRole('button', { name: 'Use a sample photo' }).click();
  await page.getByRole('textbox', { name: 'Score' }).fill('60000000');
  await page.getByRole('button', { name: 'Review score' }).click();
  await page.getByRole('button', { name: 'Submit score' }).click();
  await go(page, '/lines');
  await expect(page.getByText('You are not in a line')).toBeVisible();
});

test('a score only comes through a line: no started turn, no score form', async ({ page }) => {
  await open(page, '/submit', 'Team');
  await expect(page.getByText('Get in line first.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review score' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Go to Lines' })).toBeVisible();
  // Nor from the machine page.
  await go(page, '/machines/south-park');
  await expect(page.getByRole('link', { name: /Submit a score/ })).toHaveCount(0);
});

test('accepting a challenge makes it live', { tag: '@quick' }, async ({ page }) => {
  await open(page, '/challenges', 'Team');
  await expect(page.getByText('Flip City challenged you on Godzilla.')).toBeVisible();
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Flip City challenged you on Godzilla.')).toHaveCount(0);
  // Flip City's 147 million is ahead of Left & Right's 89 million.
  await expect(page.getByText('Flip City leads.')).toBeVisible();
});

test('the machine page shows its line and tonight\'s board', async ({ page }) => {
  await open(page, '/machines/godzilla', 'Team');
  await expect(page.getByRole('heading', { name: 'Godzilla' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Score 147,270,340' }).first()).toBeVisible();
  await expect(page.getByText('(you)').first()).toBeVisible();

  // Venom broke at 7:40 PM: no submit button, and its scores are marked as not counting.
  await go(page, '/machines/venom');
  await expect(page.getByText(/Out tonight/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Submit a score/ })).toHaveCount(0);
});

test('a team needing a sub asks someone on the sub list, and a yes fills in the name', async ({ page }) => {
  await open(page, '/admin/check-in', 'Admin');
  await page.getByRole('button', { name: 'Undo check-in for Left & Right' }).click();
  await become(page, 'Team');
  await go(page, '/');
  await page.getByRole('group', { name: 'Is Riley here?' }).getByRole('button', { name: 'Sub' }).click();
  await page.getByRole('button', { name: 'Dana (she/her)' }).click();
  await expect(page.getByText(/Asked Dana\. Waiting for their answer/)).toBeVisible();
  // In the sample league, players on the sub list say yes after a moment.
  await expect(page.getByText('Dana said yes.')).toBeVisible();
  await expect(page.getByLabel("Sub's name, in for Riley")).toHaveValue('Dana');
});
