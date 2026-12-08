// Every built napplet at the four napplet-ui frames, dark and light: it opens,
// paints its whole surface, never scrolls sideways, and shows no title header.
// Each frame is saved to <name>/screenshots/<frame>-<scheme>.png (the PR
// screenshots). Build first.

import { existsSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { napplets } from '../../kit/scripts/each.ts';
import { open, SIZES } from '../napplet.ts';

const only = process.env.NAPPLETS?.split(',').filter(Boolean);
const built = napplets().filter((dir) => existsSync(join(dir, 'dist', 'index.html')) && (!only || only.includes(basename(dir))));

for (const dir of built) {
  const name = basename(dir);
  for (const [frame, size] of Object.entries(SIZES)) {
    for (const scheme of ['dark', 'light'] as const) {
      test(`${name} at ${frame} (${size.join('×')}), ${scheme}`, async ({ page }) => {
        const n = await open(page, name, { size, scheme });
        // let data arrive and the first frames paint
        await page.waitForTimeout(1500);
        const body = n.frame.locator('body');
        const metrics = await body.evaluate((el) => ({
          scrollWidth: el.ownerDocument.documentElement.scrollWidth,
          clientWidth: el.ownerDocument.documentElement.clientWidth,
          headings: el.ownerDocument.querySelectorAll('h1').length,
          background: getComputedStyle(el).backgroundColor,
        }));
        expect(metrics.scrollWidth, 'no horizontal scroll').toBeLessThanOrEqual(metrics.clientWidth + 1);
        expect(metrics.headings, 'no title header').toBe(0);
        expect(metrics.background).not.toBe('rgba(0, 0, 0, 0)');
        mkdirSync(join(dir, 'screenshots'), { recursive: true });
        await page.screenshot({ path: join(dir, 'screenshots', `${frame}-${scheme}.png`) });
      });
    }
  }
}
