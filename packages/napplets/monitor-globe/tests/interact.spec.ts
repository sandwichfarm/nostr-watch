// The map's interactions: zoom buttons and keys, groups that split or list,
// tooltips on hover and focus, the keyboard's marker, and the rings for what
// arrived live (a 30166 published on the mock relays while the napplet runs).

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { open, type Opened, type OpenOptions } from '../../harness/napplet.ts';

type Ev = { kind: number; pubkey: string; created_at: number; tags: string[][] };
const events = JSON.parse(readFileSync(new URL('../../harness/fixtures/nip66.json', import.meta.url), 'utf8')) as Ev[];
const located = [...new Set(events.filter((e) => e.kind === 10166 && e.tags.some((t) => t[0] === 'g' && t[1])).map((e) => e.pubkey))];
const placedRelay = events.find((e) => e.kind === 30166 && located.includes(e.pubkey) && e.tags.some((t) => t[0] === 'g' && t[1]))!;
const RELAY = placedRelay.tags.find((t) => t[0] === 'd')![1];
// two relays at one place (they never split) and one elsewhere
const PLACES = '52.37,4.9,o,wss://one.example/ 52.37,4.9,o,wss://two.example/ 41.9,12.5,x,wss://three.example/';

const start = (page: Page, options: OpenOptions = {}) => open(page, 'monitor-globe', { size: [900, 600], ...options });
const stage = (n: Opened) => n.frame.getByTestId('stage');
const zoom = (n: Opened) => n.frame.locator('[data-param="zoom"]').inputValue();

/** Publish a 30166 on the mock relays now, as `monitor`, for `url` (it reaches live subscriptions). */
const publish = (n: Opened, monitor: string, url: string, geohash = 'u173zq') =>
  n.page.evaluate(({ monitor, url, geohash }) => {
    window.harness!.env.store.publish({ kind: 30166, created_at: Math.floor(Date.now() / 1000) + 1, content: '', tags: [['d', url], ['g', geohash]] }, monitor);
  }, { monitor, url, geohash });

test('zoom buttons, keys and reset', async ({ page }) => {
  const n = await start(page, { config: { projection: 'flat', rotation: 0 } });
  await n.frame.getByTestId('gear').click();
  await n.frame.getByTestId('zoom-in').click();
  await expect.poll(async () => Number(await zoom(n))).toBe(1.5);
  await stage(n).focus();
  await page.keyboard.press('+');
  await expect.poll(async () => Number(await zoom(n))).toBe(2.25);
  await page.keyboard.press('-');
  await expect.poll(async () => Number(await zoom(n))).toBe(1.5);
  await n.frame.getByTestId('zoom-reset').click();
  await expect.poll(async () => Number(await zoom(n))).toBe(1);
});

test('the wheel off the centre of the flat map zooms', async ({ page }) => {
  const n = await start(page, { config: { projection: 'flat', rotation: 0, paused: true, zoom: 2 } });
  const box = (await n.frame.getByTestId('globe').boundingBox())!;
  const [x, y] = [box.x + box.width / 2 + 150, box.y + box.height / 2 - 60];
  await page.mouse.move(x, y);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
  await expect.poll(async () => Number(await zoom(n))).toBeGreaterThan(2);
});

test('relays group by zoom level; a group zooms in until it splits', async ({ page }) => {
  const n = await start(page, { config: { layer: 'relays', projection: 'flat', rotation: 0 } });
  await expect.poll(async () => Number(await stage(n).getAttribute('data-groups'))).toBeGreaterThan(0);
  const group = n.frame.locator('[data-testid="group"][data-splittable="true"]').first();
  const count = Number(await group.getAttribute('data-count'));
  expect(count).toBeGreaterThan(1);
  const box = (await group.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(n.frame.getByTestId('tip')).toContainText(`${count} relays`);
  const before = Number(await stage(n).getAttribute('data-level'));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => Number(await stage(n).getAttribute('data-level'))).toBeGreaterThan(before);
});

test('relays at one place list; each opens relay; Escape closes and focus returns', async ({ page }) => {
  const n = await start(page, { intent: 'accept', config: { layer: 'reach', places: PLACES, projection: 'flat' } });
  const group = n.frame.locator('[data-testid="group"][data-splittable="false"]');
  await expect(group).toHaveCount(1);
  const box = (await group.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const list = n.frame.getByTestId('group-list');
  await expect(list).toBeVisible();
  await expect(list.getByTestId('group-item')).toHaveCount(2);
  await expect(list.getByTestId('group-item').first()).toBeFocused();
  await list.getByTestId('group-item').first().click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(1);
  const [invoke] = await n.sent('intent.invoke');
  expect((invoke.request as { payload: { url: string } }).payload.url).toMatch(/^wss:\/\/(one|two)\.example/);
  await list.getByTestId('group-item').first().focus();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(stage(n)).toBeFocused();
});

test('arrows move between markers, the focused one has a ring and a tooltip, Enter opens it', async ({ page }) => {
  const n = await start(page, { intent: 'accept', config: { layer: 'reach', places: PLACES, projection: 'flat' } });
  await expect(n.frame.locator('[data-testid="group"]')).toHaveCount(1);
  await stage(n).focus();
  // to the single relay (Rome): from the centre, then across
  for (let i = 0; i < 3 && !(await stage(n).getAttribute('data-focus'))?.startsWith('wss://three'); i++) await page.keyboard.press(i === 0 ? 'ArrowRight' : 'ArrowDown');
  await expect(stage(n)).toHaveAttribute('data-focus', 'wss://three.example/');
  await expect(n.frame.getByTestId('focus-ring')).toHaveAttribute('data-for', 'wss://three.example/');
  await expect(n.frame.getByTestId('tip')).toBeVisible();
  await expect(n.frame.getByTestId('tip')).toContainText('three.example');
  await expect(n.frame.getByTestId('map-live')).toContainText('three.example');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(1);
  const [invoke] = await n.sent('intent.invoke');
  expect((invoke.request as { payload: { url: string } }).payload.url).toBe('wss://three.example/');
  await page.keyboard.press('Escape');
  await expect(stage(n)).toHaveAttribute('data-focus', '');
});

test('a relay gets the seen-live ring only once a 30166 for it arrives', async ({ page }) => {
  const n = await start(page, { config: { layer: 'reach', places: PLACES, projection: 'flat' } });
  await expect(n.frame.locator('[data-testid="group"]')).toHaveCount(1);
  await expect(n.frame.getByTestId('seen-ring')).toHaveCount(0);
  await publish(n, located[0], 'wss://three.example');
  await expect(n.frame.locator('[data-testid="seen-ring"][data-id="wss://three.example/"]')).toHaveCount(1);
  await expect(stage(n)).toHaveAttribute('data-seen', '1');
});

test('the reports layer rings a relay it lands once seen live', async ({ page }) => {
  const n = await start(page, { config: { monitors: placedRelay.pubkey, rotation: 0 } });
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', placedRelay.pubkey);
  await expect(n.frame.getByTestId('seen-ring')).toHaveCount(0);
  await publish(n, placedRelay.pubkey, RELAY, placedRelay.tags.find((t) => t[0] === 'g' && t[1])![1]);
  await expect(n.frame.getByTestId('seen-ring')).toHaveCount(1);
});

test('monitors: rings by schedule, and an active ring for one that publishes', async ({ page }) => {
  const n = await start(page, { config: { layer: 'monitors', projection: 'flat', rotation: 0 } });
  await expect.poll(() => n.frame.getByTestId('schedule-ring').count()).toBeGreaterThan(0);
  await expect(n.frame.getByTestId('legend')).toContainText('published just now');
  await expect(n.frame.getByTestId('active-ring')).toHaveCount(0);
  await publish(n, located[0], 'wss://anything.example');
  await expect(n.frame.getByTestId('active-ring')).toHaveCount(1);
});

test("a monitor where relays group is drawn above their badge, and it is what the pointer finds", async ({ page }) => {
  const n = await start(page, { config: { layer: 'relays', projection: 'flat', rotation: 0, paused: true } });
  await expect.poll(async () => Number(await stage(n).getAttribute('data-groups'))).toBeGreaterThan(0);
  await expect.poll(() => n.frame.getByTestId('monitor-mark').count()).toBeGreaterThan(0);
  // a monitor whose mark lies on a relays' badge
  const under = await n.frame.getByTestId('stage').evaluate((el) => {
    const doc = el.ownerDocument;
    const badges = [...doc.querySelectorAll('[data-testid="group"] circle')].map((c) => c.getBoundingClientRect());
    for (const m of doc.querySelectorAll('[data-testid="monitor-mark"]')) {
      const r = m.getBoundingClientRect();
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      if (badges.some((b) => x > b.left && x < b.right && y > b.top && y < b.bottom)) return m.getAttribute('data-id');
    }
    return null;
  });
  expect(under, 'a monitor sits under a relays badge in the fixtures').not.toBeNull();
  const mark = n.frame.locator(`[data-testid="monitor-mark"][data-id="${under}"]`);
  const box = (await mark.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(n.frame.getByTestId('tip')).toBeVisible();
  await expect(n.frame.getByTestId('tip')).not.toContainText('relays');
});
