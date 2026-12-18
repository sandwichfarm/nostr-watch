// The monitor globe without WebGL: the 2D canvas fallback runs fibre mode too.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

test.use({ launchOptions: { args: ['--disable-webgl', '--disable-3d-apis'] } });

test('fibre mode runs on the 2D canvas fallback', async ({ page }) => {
  const n = await open(page, 'monitor-globe', { size: [900, 600], scheme: 'dark', config: { mode: 'one', 'relays-list': 'show' } });
  await expect(n.frame.getByTestId('globe')).toHaveAttribute('data-renderer', '2d');
  await n.frame.getByTestId('gear').click();
  await n.frame.locator('select[data-param="animation"]').selectOption('fibre');
  await n.frame.getByTestId('gear').click();
  await expect(n.frame.getByTestId('stage')).toHaveAttribute('data-animation', 'fibre');
  const before = await n.frame.locator('.side-row.hit').count();
  await expect.poll(() => n.frame.locator('.side-row.hit').count(), { timeout: 10_000 }).toBeGreaterThan(before);
  // let projectiles fired before the switch fade out
  await page.waitForTimeout(3000);
  await page.screenshot({ path: new URL('../screenshots/fibre-2d-dark.png', import.meta.url).pathname });
});

test('the 2D canvas fallback has the flat projection too', async ({ page }) => {
  const n = await open(page, 'monitor-globe', { size: [900, 600], scheme: 'dark', config: { mode: 'one', 'relays-list': 'show' } });
  await expect(n.frame.getByTestId('globe')).toHaveAttribute('data-renderer', '2d');
  await n.frame.getByTestId('projections').getByText('flat').click();
  await expect(n.frame.getByTestId('globe')).toHaveAttribute('data-flatness', '1');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: new URL('../screenshots/flat-2d-dark.png', import.meta.url).pathname });
});

test('a beacon is clicked on the 2D canvas fallback', async ({ page }) => {
  const n = await open(page, 'monitor-globe', { size: [900, 600], config: { projection: 'flat', zoom: 4, rotation: 0, paused: true, mode: 'many' } });
  const box = (await n.frame.getByTestId('globe').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // it is the only one shown, so it stays, and says so
  await expect(n.frame.getByTestId('status')).toContainText('at least one monitor');
  await page.screenshot({ path: new URL('../screenshots/beacon-2d-clicked.png', import.meta.url).pathname });
});
