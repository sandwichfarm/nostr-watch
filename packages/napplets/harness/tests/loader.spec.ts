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

/** Share of pixels that differ noticeably (any channel by more than 6) between two PNGs of one size. */
const differ = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(async ([x, y]) => {
    const pixels = async (src: string) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, c.width, c.height).data;
    };
    const [p, q] = await Promise.all([pixels(x), pixels(y)]);
    let off = 0;
    for (let i = 0; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 6) off++;
    return off / (p.length / 4);
  }, [`data:image/png;base64,${a.toString('base64')}`, `data:image/png;base64,${b.toString('base64')}`] as const);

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
    // the sphere's centre: the same pixels with the loader shown and hidden
    const box = (await stage.boundingBox())!;
    const side = Math.round(Math.min(box.width, box.height) * 0.4);
    const clip = { x: box.x + (box.width - side) / 2, y: box.y + (box.height - side) / 2, width: side, height: side };
    const loader = page.getByTestId('loader');
    await page.waitForTimeout(300);
    await loader.evaluate((el) => (el.style.visibility = 'hidden'));
    const hidden = await page.screenshot({ clip });
    await loader.evaluate((el) => (el.style.visibility = ''));
    const shown = await page.screenshot({ clip });
    // the share of pixels that differ by more than a rendering wobble; the old z-index made it most of them
    expect(await differ(page, hidden, shown)).toBeLessThan(0.002);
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
