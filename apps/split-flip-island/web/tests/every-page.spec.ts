// Opens every page listed in the guide (src/sample/tour.ts) as the right person, at phone size,
// and checks the basics: it has its title, nothing is broken, and it fits the screen.
// A page added to the guide is covered here automatically.
import { TOUR } from '../src/sample/tour';
import { expect, expectNoSidewaysScroll, open, test, type Viewer } from './helpers';

const VIEWER: Record<string, Viewer> = { visitor: 'Visitor', team: 'Team', admin: 'Admin' };

for (const page of TOUR) {
  test(`${page.group}: "${page.title}" opens for ${page.role === 'visitor' ? 'anyone' : `a logged-in ${page.role}`}`, { tag: '@quick' }, async ({ page: browser }) => {
    // The bar TV is built for the screen behind the bar, not a phone.
    if (page.path === '/tv') await browser.setViewportSize({ width: 1600, height: 900 });
    await open(browser, page.example, VIEWER[page.role]);

    // The ? help removes its ?help=... from the address once it's open.
    const address = page.path === '?help' ? page.example.split('?')[0]! : page.example;
    await expect(browser).toHaveURL(new RegExp(`${address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    await expect(browser.getByRole('heading').first()).toBeVisible();
    await expect(browser.getByText('Not built yet')).toHaveCount(0);
    await expect(browser.getByText(/not found/i)).toHaveCount(0);
    await expectNoSidewaysScroll(browser);

    // "About this page" must know this page. The ? help (a dialog over another page) and the
    // turn alerts (/lines#turn, shown on whatever page is open) aren't pages of their own.
    if (page.path === '?help' || page.path.includes('#')) return;
    await browser.getByRole('button', { name: 'About this page' }).click();
    await expect(browser.getByRole('heading', { name: page.title, exact: true })).toBeVisible();
  });
}

test('the same pages still fit the screen in the light theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('mui-mode', 'light'));
  for (const path of ['/', '/standings', '/standings/season', '/teams/flip-city']) {
    await open(page, path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expectNoSidewaysScroll(page);
  }
});
