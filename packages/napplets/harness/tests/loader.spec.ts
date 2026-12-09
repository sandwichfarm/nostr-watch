// The loader (kit/loader.ts) through boot(), on harness/loader.html: each
// scene at the four napplet-ui frames, dark and light, saved to
// harness/screenshots/loader-<kind>-<frame>-<scheme>.png. The suite runs with
// reduced motion, so these are the still frames; one test checks it animates
// without it. A globe mounted before the data draws over it. Then: ready() fades it out, an error stops it, and a real
// napplet carries none once ready.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { open, SIZES } from '../napplet.ts';

const SHOTS = join(import.meta.dirname, '..', 'screenshots');
const KINDS = ['radar', 'field', 'mesh'] as const;

async function load(page: Page, kind: string, scheme: 'dark' | 'light' = 'dark', size: [number, number] = SIZES.regular) {
  await page.setViewportSize({ width: size[0], height: size[1] });
  await page.emulateMedia({ colorScheme: scheme });
  await page.goto(`/loader.html?kind=${kind}`);
  const canvas = page.getByTestId('loader');
  await expect(canvas).toHaveAttribute('data-kind', kind);
  return canvas;
}

/** Share of the canvas's pixels that are drawn on. */
const inked = (page: Page) =>
  page.getByTestId('loader').evaluate((el: HTMLCanvasElement) => {
    const data = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
    let drawn = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) drawn++;
    return drawn / (data.length / 4);
  });

for (const kind of KINDS) {
  for (const [frame, size] of Object.entries(SIZES)) {
    for (const scheme of ['dark', 'light'] as const) {
      test(`loader ${kind} at ${frame} (${size.join('×')}), ${scheme}`, async ({ page }) => {
        const canvas = await load(page, kind, scheme, size);
        const box = (await canvas.boundingBox())!;
        expect(box.width).toBeCloseTo(size[0], 0);
        expect(box.height).toBeCloseTo(size[1], 0);
        // DPR-aware: the backing store matches the device pixels
        const backing = await canvas.evaluate((el: HTMLCanvasElement) => [el.width / el.clientWidth, devicePixelRatio]);
        expect(backing[0]).toBeCloseTo(backing[1], 1);
        expect(await inked(page)).toBeGreaterThan(0.002);
        await expect(page.getByTestId('status')).toHaveText('loading monitors…');
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: join(SHOTS, `loader-${kind}-${frame}-${scheme}.png`) });
      });
    }
  }
}

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  for (const kind of KINDS) {
    test(`loader ${kind} animates`, async ({ page }) => {
      const canvas = await load(page, kind);
      const frameOf = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
      const first = await frameOf();
      await page.waitForTimeout(300);
      expect(await frameOf()).not.toBe(first);
    });
  }
});

for (const kind of KINDS) {
  test(`loader ${kind} stays behind a globe mounted before the data`, async ({ page }) => {
    await page.setViewportSize({ width: SIZES.regular[0], height: SIZES.regular[1] });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`/loader.html?kind=${kind}&globe=1`);
    await expect(page.getByTestId('loader')).toHaveAttribute('data-kind', kind);
    const stage = page.getByTestId('stage');
    await expect(stage.locator('canvas')).toHaveCount(1);
    await page.waitForTimeout(300);
    // the sphere's centre: the same pixels with the loader shown and hidden
    const box = (await stage.boundingBox())!;
    const clip = { x: box.x + box.width / 2 - 40, y: box.y + box.height / 2 - 40, width: 80, height: 80 };
    const shown = await page.screenshot({ clip });
    await page.getByTestId('loader').evaluate((el) => (el.style.visibility = 'hidden'));
    const hidden = await page.screenshot({ clip });
    await page.getByTestId('loader').evaluate((el) => (el.style.visibility = ''));
    expect(shown.equals(hidden)).toBe(true);
    // and it still draws around the globe
    expect(await inked(page)).toBeGreaterThan(0.002);
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `loader-${kind}-globe-dark.png`) });
  });
}

test('ready() fades the loader out and removes it', async ({ page }) => {
  await load(page, 'radar');
  await page.evaluate(() => {
    window.loaderApp!.ready();
    window.loaderApp!.ready();
  });
  await expect(page.locator('canvas.kit-loader.out')).toHaveCount(1);
  await expect(page.getByTestId('loader')).toHaveCount(0, { timeout: 1000 });
  await expect(page.locator('.body.loading')).toHaveCount(0);
});

test('an error status stops the loader', async ({ page }) => {
  await load(page, 'mesh');
  await page.evaluate(() => window.loaderApp!.status('Could not read monitor data', 'error'));
  await expect(page.getByTestId('loader')).toHaveCount(0, { timeout: 1000 });
  await expect(page.getByTestId('status')).toHaveText('Could not read monitor data');
});

test('a napplet carries no loader once it is ready', async ({ page }) => {
  const n = await open(page, 'template');
  await expect(n.frame.getByTestId('loader')).toHaveCount(0, { timeout: 1000 });
});
