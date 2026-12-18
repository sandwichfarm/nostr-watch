// The map's overlays as they look: zoom buttons, tooltips, group badges and
// lists, the keyboard's ring, the live rings and the legend, at the four
// napplet-ui frames in both schemes (each stays inside the frame), and the
// PR's screenshots of them (monitor-globe/screenshots/interact-*.png).
// SHOTS=<dir> also saves every frame's picture there.

import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { open, SIZES, type Opened, type OpenOptions } from '../../harness/napplet.ts';

type Ev = { kind: number; pubkey: string; created_at: number; tags: string[][] };
const events = JSON.parse(readFileSync(new URL('../../harness/fixtures/nip66.json', import.meta.url), 'utf8')) as Ev[];
const tag = (e: Ev, name: string) => e.tags.find((t) => t[0] === name && t[1])?.[1];
const located = [...new Set(events.filter((e) => e.kind === 10166 && tag(e, 'g')).map((e) => e.pubkey))];
/** Relays with a place, as their newest 30166 gives it. */
const placed = [...new Map(events.filter((e) => e.kind === 30166 && tag(e, 'g')).map((e) => [tag(e, 'd')!, tag(e, 'g')!])).entries()];
const PLACES = '52.37,4.9,o,wss://one.example/ 52.37,4.9,o,wss://two.example/ 52.37,4.9,o,wss://three.example/ 41.9,12.5,x,wss://four.example/';

const dir = new URL('../screenshots/', import.meta.url).pathname;
const shot = (page: Page, name: string) => page.screenshot({ path: join(dir, `${name}.png`) });
const extra = process.env.SHOTS;
if (extra) mkdirSync(extra, { recursive: true });

const start = (page: Page, options: OpenOptions = {}) => open(page, 'monitor-globe', { size: [900, 600], ...options });
const stage = (n: Opened) => n.frame.getByTestId('stage');
const center = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as const;
};
const publish = (n: Opened, monitor: string, url: string, geohash: string) =>
  n.page.evaluate(({ monitor, url, geohash }) => {
    window.harness!.env.store.publish({ kind: 30166, created_at: Math.floor(Date.now() / 1000) + 1, content: '', tags: [['d', url], ['g', geohash]] }, monitor);
  }, { monitor, url, geohash });

/** `inner` lies inside `outer` (to the pixel). */
async function inside(inner: Locator, outer: Locator, what: string) {
  const [a, b] = [(await inner.boundingBox())!, (await outer.boundingBox())!];
  expect(a.x, `${what}: left`).toBeGreaterThanOrEqual(b.x - 1);
  expect(a.y, `${what}: top`).toBeGreaterThanOrEqual(b.y - 1);
  expect(a.x + a.width, `${what}: right`).toBeLessThanOrEqual(b.x + b.width + 1);
  expect(a.y + a.height, `${what}: bottom`).toBeLessThanOrEqual(b.y + b.height + 1);
}

for (const [frame, size] of Object.entries(SIZES)) {
  for (const scheme of ['dark', 'light'] as const) {
    test(`overlays stay inside the ${frame} frame (${size.join('×')}), ${scheme}`, async ({ page }) => {
      const n = await start(page, { size, scheme, config: { layer: 'relays', projection: 'flat', rotation: 0 } });
      const map = n.frame.getByTestId('stage');
      await expect.poll(async () => Number(await map.getAttribute('data-groups'))).toBeGreaterThan(0);
      const zoomIn = n.frame.getByTestId('zoom-in');
      if (frame === 'tiny') await expect(zoomIn).toBeHidden();
      else {
        await expect(zoomIn).toBeVisible();
        for (const id of ['zoom-in', 'zoom-out', 'zoom-reset']) await inside(n.frame.getByTestId(id), map, id);
      }
      const legend = n.frame.getByTestId('legend');
      if (await legend.isVisible()) await inside(legend, map, 'legend');
      await map.focus();
      await page.keyboard.press('ArrowRight');
      await expect(map).not.toHaveAttribute('data-focus', '');
      await expect(n.frame.getByTestId('focus-ring')).toHaveAttribute('data-for', (await map.getAttribute('data-focus'))!);
      const tip = n.frame.getByTestId('tip');
      await expect(tip).toBeVisible();
      await inside(tip, map, 'tip');
      const scroll = await map.evaluate((el) => el.ownerDocument.documentElement.scrollWidth - el.ownerDocument.documentElement.clientWidth);
      expect(scroll, 'no horizontal scroll').toBeLessThanOrEqual(1);
      if (extra) await page.screenshot({ path: join(extra, `frame-${frame}-${scheme}.png`) });
    });
  }
}

for (const scheme of ['dark', 'light'] as const) {
  test(`zoomed in on the flat map, a group's tooltip, ${scheme}`, async ({ page }) => {
    const n = await start(page, { scheme, config: { layer: 'relays', projection: 'flat', rotation: 0 } });
    await expect.poll(async () => Number(await stage(n).getAttribute('data-groups'))).toBeGreaterThan(0);
    // into the biggest group: the map zooms in around it until it splits
    const counts = await n.frame.locator('[data-testid="group"]').evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-count'))));
    const biggest = n.frame.locator(`[data-testid="group"][data-count="${Math.max(...counts)}"]`).first();
    const level = Number(await stage(n).getAttribute('data-level'));
    // near its rim: a monitor drawn at its centre would take the click
    const b = (await biggest.boundingBox())!;
    await page.mouse.click(b.x + b.width - 3, b.y + b.height / 2);
    await expect.poll(async () => Number(await stage(n).getAttribute('data-level'))).toBeGreaterThan(level);
    await page.waitForTimeout(400);
    const group = n.frame.locator('[data-testid="group"]:visible').first();
    await expect(group).toBeVisible();
    const count = await group.getAttribute('data-count');
    await page.mouse.move(...(await center(group)));
    const tip = n.frame.getByTestId('tip');
    await expect(tip).toContainText(`${count} relays`);
    await expect(tip).toHaveAttribute('data-via', 'pointer');
    await inside(tip, stage(n), 'tip');
    await shot(page, `interact-zoom-tip-${scheme}`);
  });
}

test('a group at one place lists its relays', async ({ page }) => {
  const n = await start(page, { config: { layer: 'reach', places: PLACES, projection: 'flat', rotation: 0 } });
  const group = n.frame.locator('[data-testid="group"][data-splittable="false"]');
  await expect(group).toHaveCount(1);
  await page.mouse.click(...(await center(group)));
  const list = n.frame.getByTestId('group-list');
  await expect(list.getByTestId('group-item')).toHaveCount(3);
  await inside(list, stage(n), 'group list');
  await shot(page, 'interact-group-list');
});

test("the keyboard's marker: a ring and a tooltip", async ({ page }) => {
  const n = await start(page, { config: { layer: 'relays', projection: 'flat', rotation: 0 } });
  await expect.poll(async () => Number(await stage(n).getAttribute('data-groups'))).toBeGreaterThan(0);
  await stage(n).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  const focused = (await stage(n).getAttribute('data-focus'))!;
  expect(focused).not.toBe('');
  await expect(n.frame.getByTestId('focus-ring')).toHaveAttribute('data-for', focused);
  await expect(n.frame.getByTestId('tip')).toHaveAttribute('data-via', 'key');
  await shot(page, 'interact-focus');
});

test('relays seen live get rings', async ({ page }) => {
  const n = await start(page, { config: { layer: 'relays', projection: 'flat', rotation: 0 } });
  await expect.poll(async () => Number(await stage(n).getAttribute('data-groups'))).toBeGreaterThan(0);
  const some = placed.filter((_, i) => i % 3 === 0).slice(0, 12);
  for (const [i, [url, geohash]] of some.entries()) await publish(n, located[i % located.length], url, geohash);
  await expect.poll(async () => Number(await stage(n).getAttribute('data-seen'))).toBe(some.length);
  await expect.poll(() => n.frame.getByTestId('seen-ring').count()).toBeGreaterThan(0);
  await shot(page, 'interact-seen');
});

test('monitors: schedule rings, and active rings for those that publish', async ({ page }) => {
  const n = await start(page, { config: { layer: 'monitors', projection: 'flat', rotation: 0 } });
  await expect.poll(() => n.frame.getByTestId('schedule-ring').count()).toBeGreaterThan(0);
  for (const monitor of located.slice(0, 3)) await publish(n, monitor, 'wss://anything.example', 'u173zq');
  await expect.poll(() => n.frame.getByTestId('active-ring').count()).toBeGreaterThan(0);
  const ring = n.frame.getByTestId('active-ring').first();
  await page.mouse.move(...(await center(ring)));
  await expect(n.frame.getByTestId('tip')).toContainText('published just now');
  await shot(page, 'interact-monitors-active');
});

test("the globe: a group's tooltip", async ({ page }) => {
  const n = await start(page, { config: { layer: 'relays', projection: 'globe', rotation: 0, paused: true} });
  const group = n.frame.locator('[data-testid="group"]:visible').first();
  await expect(group).toBeVisible();
  const count = await group.getAttribute('data-count');
  await page.mouse.move(...(await center(group)));
  await expect(n.frame.getByTestId('tip')).toContainText(`${count} relays`);
  await shot(page, 'interact-globe-tip');
});
