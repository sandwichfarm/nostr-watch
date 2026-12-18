// What the globe starts with, and the flat map: it has no edge at any size, stops
// at the poles, and repeats east and west.

import { expect, test, type Page } from '@playwright/test';
import { open, SIZES, type Opened, type OpenOptions } from '../../harness/napplet.ts';
import { contain, cover, panLimit } from '../../kit/globe/unroll.ts';

const shot = (page: Page, name: string) => page.screenshot({ path: new URL(`../screenshots/${name}.png`, import.meta.url).pathname });
const globe = (n: Opened) => n.frame.getByTestId('globe');
/** The map alone, still: nothing flies and nothing turns, so two pictures of one place are the same. */
const STILL = { projection: 'flat', paused: true, rotation: 0, legend: false, texture: false };
const start = (page: Page, options: OpenOptions) => open(page, 'monitor-globe', options);
/** Two frames drawn since now. */
const drawn = (n: Opened) => globe(n).evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done())))));

/** Canvas pixels the surface does not cover: the canvas is clear where nothing is drawn. */
async function bare(n: Opened): Promise<number> {
  await drawn(n);
  return globe(n).evaluate((el) => {
    const source = el as HTMLCanvasElement;
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = [source.width, source.height];
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(source, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    let clear = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) clear++;
    return clear;
  });
}

/** Drag by (dx, dy) in steps that fit the canvas. */
async function drag(page: Page, n: Opened, dx: number, dy: number): Promise<void> {
  const box = (await globe(n).boundingBox())!;
  const parts = Math.ceil(Math.max(Math.abs(dx) / (box.width * 0.8), Math.abs(dy) / (box.height * 0.8)));
  const [sx, sy] = [dx / parts, dy / parts];
  for (let i = 0; i < parts; i++) {
    const [x, y] = [box.x + box.width / 2 - sx / 2, box.y + box.height / 2 - sy / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + sx, y + sy, { steps: 2 });
    await page.mouse.up();
  }
  await page.mouse.move(0, 0);
  await drawn(n);
}

/** How different two pictures are: the share of pixels that differ clearly. */
async function difference(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(async ([x, y]) => {
    const read = async (src: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${src}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const [p, q] = [await read(x), await read(y)];
    let differ = 0;
    for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 120) differ++;
    return differ / (p.length / 4);
  }, [a.toString('base64'), b.toString('base64')]);
}

test('it starts as a globe, cycling, with no list of relays', async ({ page }) => {
  const n = await start(page, { size: SIZES.regular });
  await expect(globe(n)).toHaveAttribute('data-projection', 'globe');
  await expect(globe(n)).toHaveAttribute('data-flatness', '0');
  await expect(n.frame.locator('#app')).toHaveAttribute('data-mode', 'cycle');
  await expect(n.frame.getByTestId('relays-list')).toBeHidden();
  await page.waitForTimeout(1200);
  await shot(page, 'defaults');
});

for (const renderer of ['webgl', '2d']) {
  test.describe(`the flat map (${renderer})`, () => {
    test.beforeEach(async ({ page }) => {
      // without WebGL the whole map is drawn in script, every frame
      test.slow(renderer === '2d');
      if (renderer === '2d') await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
          return kind.startsWith('webgl') ? null : (get as (...args: unknown[]) => unknown).call(this, kind, ...rest);
        } as typeof get;
      });
    });

    // the 2D canvas is slow without a GPU: a frame that fits by its height and one that fits by its width
    const sizes = Object.entries({ ...SIZES, strip: [1200, 320] as [number, number] }).filter(([name]) => renderer === 'webgl' || ['compact', 'strip'].includes(name));
    for (const [name, size] of sizes) {
      test(`fills the frame and stops at the poles, ${name}`, async ({ page }) => {
        const n = await start(page, { size, config: { ...STILL, zoom: 0.5 } });
        await expect(globe(n)).toHaveAttribute('data-renderer', renderer);
        expect(await bare(n)).toBe(0);
        if (renderer === 'webgl') await shot(page, `flat-${name}`);
        // no further out with the wheel
        const before = await globe(n).screenshot();
        await globe(n).hover();
        for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 150);
        await page.mouse.move(0, 0);
        await drawn(n);
        expect(await difference(page, before, await globe(n).screenshot())).toBeLessThan(0.002);
        // in a little, then as far north and south as it goes (at this zoom the poles are at most 2.2 frames apart)
        await globe(n).hover();
        for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -150);
        for (const [way, dy] of [['north', 1.5 * size[1]], ['south', -2.3 * size[1]]] as const) {
          await drag(page, n, 0, dy);
          expect(await bare(n)).toBe(0);
          const stopped = await globe(n).screenshot();
          await drag(page, n, 0, Math.sign(dy) * 100);
          expect(await difference(page, stopped, await globe(n).screenshot())).toBeLessThan(0.002);
          if (renderer === 'webgl' && name === 'regular') await shot(page, `flat-${way}`);
        }
      });
    }

    test('repeats: once round is the same picture, either way', async ({ page }) => {
      const n = await start(page, { size: SIZES.regular, config: STILL });
      const { width, height } = (await globe(n).boundingBox())!;
      const world = Math.max(width, 2 * height);
      const before = await globe(n).screenshot();
      await drag(page, n, world / 2, 0);
      expect(await bare(n)).toBe(0);
      expect(await difference(page, before, await globe(n).screenshot())).toBeGreaterThan(0.01);
      await drag(page, n, world / 2, 0);
      expect(await difference(page, before, await globe(n).screenshot())).toBeLessThan(0.003);
      await drag(page, n, -2 * world, 0);
      expect(await difference(page, before, await globe(n).screenshot())).toBeLessThan(0.003);
    });

    test('a layer that fits its places shows them all in a tall frame', async ({ page }) => {
      const n = await start(page, { size: SIZES.compact, config: { ...STILL, layer: 'reach', places: '50,-20,o,wss://west.example/ 50,20,o,wss://east.example/' } });
      const box = (await globe(n).boundingBox())!;
      // the box around them (kit/places.ts) is 64° wide, centred on 50°N 0°E
      const zoom = (360 / 64) * contain(box.width, box.height);
      const perDegree = (cover(box.width, box.height) * zoom * Math.PI) / 180;
      const centre = Math.min(50, panLimit(box.width, box.height, zoom));
      for (const [lon, name] of [[-20, 'west.example'], [20, 'east.example']] as const) {
        const [x, y] = [box.width / 2 + lon * perDegree, box.height / 2 - (50 - centre) * perDegree];
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(box.width);
        await page.mouse.move(box.x + x, box.y + y);
        await expect(n.frame.getByTestId('tip')).toHaveText(name);
      }
    });
  });
}

test('the globe\'s own zoom is kept when the map can go no further out', async ({ page }) => {
  const n = await start(page, { size: SIZES.regular, config: { paused: true, zoom: 0.6 } });
  await n.frame.getByTestId('gear').click();
  await n.frame.getByTestId('projections').getByText('flat').click();
  await expect(n.frame.locator('[data-param="glow"]')).toBeHidden();
  await globe(n).hover({ position: { x: 60, y: 300 } });
  await page.mouse.wheel(0, 150);
  await expect(n.frame.locator('[data-param="zoom"]')).toHaveValue('0.6');
  await page.mouse.wheel(0, -100);
  await expect.poll(async () => Number(await n.frame.locator('[data-param="zoom"]').inputValue())).toBeGreaterThan(1);
});
