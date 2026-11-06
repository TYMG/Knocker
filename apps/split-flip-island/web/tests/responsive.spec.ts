// The rule of three: phones first, then a computer browser at any width, then an iPad at league night.
// Each main page is opened at a phone, an iPad held upright, an iPad held sideways and a laptop.
// It must fit with no sideways scroll, and it gets two columns from 900px wide, never on a phone.
import { expect, expectNoSidewaysScroll, open, test, type Viewer } from './helpers';

const SIZES = [
  { name: 'phone', width: 390, height: 844, two: false },
  { name: 'iPad upright', width: 820, height: 1180, two: false },
  { name: 'iPad sideways', width: 1180, height: 820, two: true },
  { name: 'laptop', width: 1440, height: 900, two: true }
];

const PAGES: { path: string; as: Viewer; split: boolean }[] = [
  { path: '/', as: 'Team', split: true },
  { path: '/teams/bumper-crop', as: 'Team', split: true },
  { path: '/lines', as: 'Team', split: true },
  { path: '/challenges', as: 'Team', split: true },
  { path: '/standings', as: 'Team', split: true },
  { path: '/standings/season', as: 'Team', split: false },
  { path: '/machines', as: 'Team', split: false },
  { path: '/admin', as: 'Admin', split: false },
  { path: '/admin/check-in', as: 'Admin', split: true },
  { path: '/admin/scores', as: 'Admin', split: false },
  { path: '/admin/lines', as: 'Admin', split: false },
  { path: '/admin/lineup', as: 'Admin', split: false }
];

for (const size of SIZES) {
  test.describe(`${size.name} (${size.width}px)`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });
    for (const p of PAGES) {
      test(`${p.path} fits`, async ({ page }) => {
        await open(page, p.path, p.as);
        await expect(page.getByRole('heading').first()).toBeVisible();
        await expectNoSidewaysScroll(page);
        if (p.split) await expect(page.getByTestId('two-columns')).toHaveCount(size.two ? 1 : 0);
      });
    }
  });
}
