// The monitor globe's modes, projections, settings, memory and intents, and the
// PR's screenshots of them (monitor-globe/screenshots/*.png).

import { readFileSync } from 'node:fs';
import { npubEncode } from 'nostr-tools/nip19';
import { expect, test, type Page } from '@playwright/test';
import { open, type Opened, type OpenOptions } from '../../harness/napplet.ts';

type Ev = { kind: number; pubkey: string; created_at: number; tags: string[][] };
const events = JSON.parse(readFileSync(new URL('../../harness/fixtures/nip66.json', import.meta.url), 'utf8')) as Ev[];
const relay = events.find((e) => e.kind === 30166 && e.tags.some((t) => t[0] === 'g' && t[1]))!.tags.find((t) => t[0] === 'd')![1];
const OPEN = 'napplet:monitor-globe/open';
const SIZE: [number, number] = [900, 600];

// one monitor and the list, unless a test says otherwise: the defaults (flat.spec.ts) cycle and show none
const start = (page: Page, { config, ...options }: OpenOptions = {}) => open(page, 'monitor-globe', { size: SIZE, config: { mode: 'one', 'relays-list': 'show', ...config }, ...options });
const shot = (page: Page, name: string) => page.screenshot({ path: new URL(`../screenshots/${name}.png`, import.meta.url).pathname });
const chip = (n: Opened) => n.frame.getByTestId('selected');
const globe = (n: Opened) => n.frame.getByTestId('globe');
const root = (n: Opened) => n.frame.locator('#app');
const shownIn = async (n: Opened) => ((await chip(n).getAttribute('data-monitors')) ?? '').split(',').filter(Boolean);
/** The beacons' monitors, as the picker lists them. */
async function beacons(n: Opened): Promise<string[]> {
  await chip(n).click();
  const all = await n.frame.locator('.mg-pick').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.pick!));
  await chip(n).click();
  return all;
}
/** Storage writes settle (kit/prefs.ts coalesces bursts for 300 ms). */
const settle = (page: Page) => page.waitForTimeout(500);

test('everything the user does is there after a reload', async ({ page }) => {
  let n = await start(page);
  const all = await beacons(n);
  await n.frame.getByTestId('modes').getByText('many').click();
  await chip(n).click();
  const picks = all.filter((m) => m !== all[0]).slice(0, 3);
  for (const m of picks) {
    const pick = n.frame.locator(`[data-pick="${m}"]`);
    if ((await pick.getAttribute('aria-pressed')) === 'false') await pick.click();
  }
  const set = await shownIn(n);
  expect(set.length).toBeGreaterThanOrEqual(3);
  await chip(n).click();
  await n.frame.getByTestId('projections').getByText('flat').click();
  await globe(n).hover();
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
  await n.frame.getByTestId('list-toggle').click();
  await n.frame.getByTestId('gear').click();
  const zoom = await n.frame.locator('[data-param="zoom"]').inputValue();
  expect(Number(zoom)).toBeGreaterThan(1.2);
  await n.frame.locator('[data-param="animation"]').selectOption('fibre');
  await n.frame.locator('[data-param="borders"]').uncheck();
  await n.frame.getByTestId('pause').click();
  await settle(page);
  await shot(page, 'persist-before');

  n = await start(page);
  expect(await shownIn(n)).toEqual(set);
  await expect(root(n)).toHaveAttribute('data-mode', 'many');
  await expect(globe(n)).toHaveAttribute('data-flatness', '1');
  await expect(n.frame.locator('[data-param="zoom"]')).toHaveValue(zoom);
  await expect(n.frame.getByTestId('relays-list')).toBeHidden();
  await expect(n.frame.getByTestId('params')).toBeVisible();
  await expect(n.frame.locator('[data-param="animation"]')).toHaveValue('fibre');
  await expect(n.frame.locator('[data-param="borders"]')).not.toBeChecked();
  await expect(n.frame.getByTestId('pause')).toHaveAttribute('aria-pressed', 'true');
  await settle(page);
  await shot(page, 'persist-after');
});

/** The middle of the canvas, in the page. */
async function middle(n: Opened): Promise<[number, number]> {
  const box = (await globe(n).boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
}

test('where the globe was dragged to is there after a reload', async ({ page }) => {
  // flat and zoomed in, a drag moves the map with the pointer: the centred monitor's beacon goes as far
  const config = { projection: 'flat', zoom: 4, rotation: 0, paused: true };
  let n = await start(page, { config });
  const tip = n.frame.getByTestId('tip');
  const [x, y] = await middle(n);
  await page.mouse.move(x, y);
  await expect(tip).toBeVisible();
  const name = await tip.textContent();
  await page.mouse.down();
  await page.mouse.move(x - 160, y - 60, { steps: 5 });
  await page.mouse.up();
  await settle(page);
  await shot(page, 'view-dragged');
  n = await start(page, { config });
  await page.mouse.move(x, y);
  await expect(n.frame.getByTestId('tip')).toBeHidden();
  await page.mouse.move(x - 160, y - 60);
  await expect(n.frame.getByTestId('tip')).toHaveText(name!);
  await shot(page, 'view-restored');
});

for (const projection of ['globe', 'flat']) {
  test(`a beacon on the ${projection} is hovered and clicked`, async ({ page }) => {
    const [a, b] = await beacons(await start(page));
    const n = await start(page, { config: { mode: 'many', monitors: `${a},${b}`, projection, zoom: 4, rotation: 0, paused: true } });
    expect(await shownIn(n)).toEqual([a, b]);
    const [x, y] = await middle(n);
    await page.mouse.move(x, y);
    await expect(n.frame.getByTestId('tip')).toBeVisible();
    await shot(page, `beacon-${projection}-hover`);
    await page.mouse.click(x, y); // the first is at the centre: a click takes it away, another brings it back
    await expect(chip(n)).toHaveAttribute('data-monitors', b);
    await settle(page);
    await shot(page, `beacon-${projection}-clicked`);
    await page.mouse.click(x, y);
    await expect(chip(n)).toHaveAttribute('data-monitors', `${b},${a}`);
  });
}

test.describe('NAP-CONFIG', () => {
  test('starts the napplet: relays-list hide, mode, projection, zoom', async ({ page }) => {
    const n = await start(page, { config: { 'relays-list': 'hide', projection: 'flat', mode: 'cycle', cycle: 30, legend: false } });
    await expect(n.frame.getByTestId('relays-list')).toBeHidden();
    await expect(n.frame.getByTestId('legend')).toBeHidden();
    await expect(globe(n)).toHaveAttribute('data-flatness', '1');
    await expect(root(n)).toHaveAttribute('data-mode', 'cycle');
    await settle(page);
    await shot(page, 'config-relays-list-hide');
  });

  test('starts on given monitors, without the toolbar', async ({ page }) => {
    const probe = await start(page);
    const [a, b, c] = await beacons(probe);
    const n = await start(page, { config: { mode: 'many', monitors: `${npubEncode(a)},${b},${c}`, toolbar: false } });
    expect(await shownIn(n)).toEqual([a, b, c]);
    await expect(n.frame.getByRole('toolbar')).toBeHidden();
    await settle(page);
    await shot(page, 'config-many-no-toolbar');
  });

  test('does not override what the user set; what it sets and the user did not, applies', async ({ page }) => {
    let n = await start(page);
    await n.frame.getByTestId('list-toggle').click();
    await n.frame.getByTestId('list-toggle').click(); // the user wants it shown
    await settle(page);
    n = await start(page, { config: { 'relays-list': 'hide', projection: 'flat' } });
    await expect(n.frame.getByTestId('relays-list')).toBeVisible();
    await expect(globe(n)).toHaveAttribute('data-projection', 'flat');
  });

  test('a change in the shell while it runs overrides, and is remembered', async ({ page }) => {
    let n = await start(page);
    await n.frame.getByTestId('projections').getByText('flat').click();
    await n.frame.getByTestId('list-toggle').click();
    await n.frame.getByTestId('list-toggle').click();
    await settle(page);
    await shot(page, 'config-live-before');
    await n.configure({ 'relays-list': 'hide', mode: 'many' });
    await expect(n.frame.getByTestId('relays-list')).toBeHidden();
    await expect(root(n)).toHaveAttribute('data-mode', 'many');
    // the keys that did not change in the shell stay the user's
    await expect(globe(n)).toHaveAttribute('data-projection', 'flat');
    await settle(page);
    await shot(page, 'config-live-after');
    n = await start(page);
    await expect(n.frame.getByTestId('relays-list')).toBeHidden();
    await expect(root(n)).toHaveAttribute('data-mode', 'many');
    await settle(page);
    await shot(page, 'config-live-reloaded');
  });

  test('every setting is in one schema of the core subset', async ({ page }) => {
    const n = await start(page);
    const registrations = (await n.sent()).filter((m) => m.type === 'config.registerSchema');
    expect(registrations).toHaveLength(1);
    expect(JSON.stringify(registrations[0].schema)).not.toMatch(/"(pattern|\$ref|oneOf|anyOf|allOf|if|then)"/);
    const { properties } = registrations[0].schema as { properties: Record<string, unknown> };
    for (const key of ['projection', 'mode', 'cycle', 'relays-list', 'zoom', 'paused', 'toolbar', 'monitors', 'layer', 'places', 'indexers']) expect(Object.keys(properties)).toContain(key);
  });
});

test.describe('modes', () => {
  test('many: monitors are added and removed, and the last one stays', async ({ page }) => {
    const n = await start(page);
    await n.frame.getByTestId('modes').getByText('many').click();
    await chip(n).click();
    const off = () => n.frame.locator('.mg-pick[aria-pressed="false"]').first();
    await off().click();
    await off().click();
    expect(await shownIn(n)).toHaveLength(3);
    await page.waitForTimeout(1000);
    await shot(page, 'mode-many-picker');
    for (const left of [2, 1]) {
      await n.frame.locator('.mg-pick[aria-pressed="true"]').first().click();
      expect(await shownIn(n)).toHaveLength(left);
    }
    const [last] = await shownIn(n);
    await n.frame.locator(`[data-pick="${last}"]`).click({ force: true });
    expect(await shownIn(n)).toEqual([last]);
    await expect(n.frame.getByTestId('status')).toContainText('at least one monitor');
    await shot(page, 'mode-many-last-stays');
  });

  test('cycle: the next monitor every n seconds; its setting shows only in cycle mode; pause stops it', async ({ page }) => {
    const n = await start(page);
    await n.frame.getByTestId('gear').click();
    const every = n.frame.locator('[data-param="cycle"]');
    await expect(every).toBeHidden();
    await shot(page, 'mode-one-panel');
    await n.frame.locator('[data-param="mode"]').selectOption('cycle');
    await expect(every).toBeVisible();
    await shot(page, 'mode-cycle-panel');
    const first = await chip(n).getAttribute('data-monitor');
    await every.fill('3');
    await n.frame.getByTestId('gear').click();
    await expect(chip(n)).not.toHaveAttribute('data-monitor', first!, { timeout: 5000 });
    await page.waitForTimeout(700);
    await shot(page, 'mode-cycle-1');
    const second = await chip(n).getAttribute('data-monitor');
    await expect(chip(n)).not.toHaveAttribute('data-monitor', second!, { timeout: 5000 });
    await page.waitForTimeout(700);
    await shot(page, 'mode-cycle-2');
    await n.frame.getByTestId('pause').click();
    const held = await chip(n).getAttribute('data-monitor');
    await page.waitForTimeout(3500);
    await expect(chip(n)).toHaveAttribute('data-monitor', held!);
  });
});

test.describe('intents', () => {
  test('npub, several monitors, and settings', async ({ page }) => {
    const n = await start(page);
    const [a, b, c] = await beacons(n);
    await n.deliver(OPEN, { monitor: `nostr:${npubEncode(b)}` });
    await expect(chip(n)).toHaveAttribute('data-monitors', b);
    await n.deliver(OPEN, { monitors: [a, npubEncode(c)], projection: 'flat', zoom: 1.5, 'relays-list': 'hide' });
    await expect(chip(n)).toHaveAttribute('data-monitors', `${a},${c}`);
    await expect(root(n)).toHaveAttribute('data-mode', 'many');
    await expect(globe(n)).toHaveAttribute('data-projection', 'flat');
    await expect(n.frame.getByTestId('relays-list')).toBeHidden();
    await settle(page);
    await shot(page, 'intent-monitors-flat');
    // one monitor joins those shown
    await n.deliver(OPEN, { monitor: b });
    await expect(chip(n)).toHaveAttribute('data-monitors', `${a},${c},${b}`);
    await settle(page);
    await shot(page, 'intent-monitor-joins');
  });

  test('what it can\'t do changes nothing and is said; the rest applies', async ({ page }) => {
    const n = await start(page);
    const before = await chip(n).getAttribute('data-monitor');
    await n.deliver(OPEN, { monitor: 'ab'.repeat(32), mode: 'sideways', projection: 'flat' });
    await expect(n.frame.getByTestId('status')).toContainText('no announcement from monitor');
    await expect(n.frame.getByTestId('status')).toContainText('mode=sideways');
    await expect(chip(n)).toHaveAttribute('data-monitor', before!);
    await expect(root(n)).toHaveAttribute('data-mode', 'one');
    await expect(globe(n)).toHaveAttribute('data-projection', 'flat');
    await shot(page, 'intent-not-understood');
    for (const junk of [{}, { monitor: { a: 1 } }, { monitors: ',,,' }, { zoom: 'NaN' }]) await n.deliver(OPEN, junk);
    await expect(chip(n)).toHaveAttribute('data-monitor', before!);
  });

  test('a monitor asked for stays: cycling stops', async ({ page }) => {
    const n = await start(page, { config: { mode: 'cycle', cycle: 3 } });
    const [a] = await beacons(n);
    await n.deliver(OPEN, { monitor: a });
    await expect(root(n)).toHaveAttribute('data-mode', 'one');
    await expect(chip(n)).toHaveAttribute('data-monitor', a);
  });

  test('one sent while it still boots wins over the remembered monitor', async ({ page }) => {
    let n = await start(page);
    const [a, b] = await beacons(n);
    await n.deliver(OPEN, { monitor: a });
    await settle(page);
    await page.goto('/shell.html?napplet=monitor-globe');
    await page.waitForFunction(() => window.harness !== undefined);
    await page.evaluate(async (monitor) => {
      const message = { type: 'intent.deliver', delivery: { sender: 'harness', archetype: 'monitor-globe', action: 'open', convention: 'napplet:monitor-globe/open', payload: { monitor } } };
      while (!window.harness!.post(message)) await new Promise((r) => setTimeout(r, 5));
    }, b);
    n = { ...n, frame: page.frameLocator('iframe[data-testid="napplet"]') };
    await n.frame.locator('html[data-ready="true"]').waitFor({ state: 'attached' });
    await expect(chip(n)).toHaveAttribute('data-monitor', b);
  });

  test('relay: that relay and the monitors that reported it', async ({ page }) => {
    const n = await start(page);
    await n.deliver(OPEN, { relay, projection: 'flat' });
    await expect(root(n)).toHaveAttribute('data-layer', 'relay');
    await expect(n.frame.getByTestId('stage')).toHaveAttribute('data-relays', '1');
    await settle(page);
    await shot(page, 'intent-relay');
    // asking for a monitor goes back to reports
    const monitor = (await chip(n).getAttribute('data-monitor'))!;
    await n.deliver(OPEN, { monitor });
    await expect(root(n)).toHaveAttribute('data-layer', 'monitor');
  });
});

test.describe('monitor-map\'s layers', () => {
  for (const [layer, config] of Object.entries({
    relays: {},
    monitors: {},
    reach: { places: '52.37,4.9,o,wss://one.example/ 48.85,2.35,s,wss://two.example/ 41.9,12.5,x,wss://three.example/' },
  })) {
    for (const projection of ['flat', 'globe']) {
      test(`${layer}, ${projection}`, async ({ page }) => {
        const n = await start(page, { config: { layer, projection, rotation: 0, ...config } });
        await expect(root(n)).toHaveAttribute('data-layer', layer);
        const [relays, monitors] = await Promise.all(['data-relays', 'data-monitors'].map(async (a) => Number(await n.frame.getByTestId('stage').getAttribute(a))));
        if (layer === 'relays') expect(relays).toBeGreaterThan(20);
        if (layer === 'monitors') expect([relays, monitors]).toEqual([0, 20]);
        if (layer === 'reach') expect([relays, monitors]).toEqual([3, 0]);
        await settle(page);
        await shot(page, `layer-${layer}-${projection}`);
      });
    }
  }
});

// The unrolling, frame by frame (motion on: reduced motion switches at once).
test.describe('the globe unrolls', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });
  test('into the flat map and back', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const n = await start(page, { config: { 'relays-list': 'hide', rotation: 0 } });
    await page.waitForTimeout(2500);
    const seen = new Set<number>();
    // there and back until every stage was caught: a screenshot can take longer than a stage lasts
    for (let round = 0; round < 6 && (round < 2 || seen.size < 3); round++) {
      const to = round % 2 ? '0' : '1';
      await n.frame.getByTestId('projections').getByText(to === '1' ? 'flat' : '3D').click();
      for (;;) {
        const at = (await globe(n).getAttribute('data-flatness'))!;
        const stage = [0.15, 0.5, 0.85].findIndex((s) => Math.abs(Number(at) - s) < 0.13);
        if (stage >= 0 && !seen.has(stage)) {
          seen.add(stage);
          await shot(page, `unroll-${stage + 1}`);
        }
        if (at === to) break;
      }
    }
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });
});

for (const scheme of ['dark', 'light'] as const) {
  test(`globe and flat side by side, ${scheme}`, async ({ page }) => {
    const n = await start(page, { scheme, config: { rotation: 0 } });
    await page.waitForTimeout(1500);
    await shot(page, `projection-globe-${scheme}`);
    await n.frame.getByTestId('projections').getByText('flat').click();
    await page.waitForTimeout(1500);
    await shot(page, `projection-flat-${scheme}`);
  });
}

test('the wheel zooms the globe, and the zoom is there after a reload', async ({ page }) => {
  let n = await start(page);
  await n.frame.getByTestId('gear').click();
  const zoom = () => n.frame.locator('[data-param="zoom"]').inputValue();
  expect(Number(await zoom())).toBe(1);
  await settle(page);
  await shot(page, 'zoom-globe-before');
  const box = (await globe(n).boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + box.height / 2);
  for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -100);
  await expect.poll(async () => Number(await zoom())).toBeGreaterThan(1.8);
  const before = await zoom();
  await settle(page);
  n = await start(page);
  expect(await zoom()).toBe(before);
  await settle(page);
  await shot(page, 'zoom-globe-after');
});

test('indexer relays: the shell\'s list is the start, the user\'s own stays', async ({ page }) => {
  const list = (n: Opened) => n.frame.locator('[data-indexer]').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.indexer));
  let n = await start(page, { config: { controls: true, indexers: ['wss://shell.example'] } });
  expect(await list(n)).toEqual(['wss://shell.example']);
  await shot(page, 'indexers-config');
  await n.frame.getByTestId('indexer-input').fill('wss://mine.example');
  await n.frame.getByTestId('indexer-add').click();
  await settle(page);
  n = await start(page, { config: { controls: true, indexers: ['wss://other.example'] } });
  expect(await list(n)).toEqual(['wss://shell.example', 'wss://mine.example']);
  await shot(page, 'indexers-user');
});
