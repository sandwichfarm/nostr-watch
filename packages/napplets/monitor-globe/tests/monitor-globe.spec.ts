// The monitor globe in the test shell: a canvas, the default monitor, the
// open intent, the remembered selection, and links to `relay`.

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { open as openNapplet, type OpenOptions } from '../../harness/napplet.ts';

/** One monitor and the list of its reports: the defaults (flat.spec.ts) cycle and show none. */
const open = (page: Page, name: string, { config, ...options }: OpenOptions = {}) => openNapplet(page, name, { config: { mode: 'one', 'relays-list': 'show', ...config }, ...options });

type Ev = { kind: number; pubkey: string; created_at: number; tags: string[][] };
const events = JSON.parse(readFileSync(new URL('../../harness/fixtures/nip66.json', import.meta.url), 'utf8')) as Ev[];
// active (kit/activity.ts): the newest event of any kind within twice the announced frequency of now (the harness rebases the newest to now - 60s)
const now = Math.max(...events.map((e) => e.created_at)) + 60;
const frequency = (pk: string) => Number(events.find((e) => e.kind === 10166 && e.pubkey === pk)?.tags.find((t) => t[0] === 'frequency')?.[1] ?? 3600) || 3600;
const active = (pk: string) => now - Math.max(...events.filter((e) => e.pubkey === pk).map((e) => e.created_at)) <= 2 * frequency(pk);
const geo = [...new Set(events.filter((e) => e.kind === 10166 && e.tags.some((t) => t[0] === 'g' && t[1])).map((e) => e.pubkey))].filter(active);
const counts = new Map(geo.map((pk) => [pk, new Set(events.filter((e) => e.kind === 30166 && e.pubkey === pk).map((e) => e.tags.find((t) => t[0] === 'd')?.[1])).size]));
const busiest = [...counts].sort((a, b) => b[1] - a[1])[0][0];
const other = [...counts].filter(([pk, n]) => pk !== busiest && n > 0).sort((a, b) => b[1] - a[1])[0][0];
const RELAY = 'napplet:relay/open';
const HINT = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay';

test('a globe canvas renders with the busiest geo monitor selected and its reports listed', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  await expect(n.frame.getByTestId('globe')).toBeVisible();
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', busiest);
  await expect(n.frame.getByTestId('hint')).toContainText(`${geo.length} active monitors with geo`);
  expect(geo.length).toBe(9);
  await expect(n.frame.locator('.side-row').first()).toBeVisible();
  expect(await n.frame.locator('.side-row').count()).toBeGreaterThan(0);
});

test('napplet:monitor-globe/open?monitor= selects that monitor', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  await n.deliver('napplet:monitor-globe/open', { monitor: other });
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', other);
  await expect(n.frame.getByTestId('reports-count')).toHaveText(`reports (${counts.get(other)})`);
});

test('the selection is remembered across a reload (NAP-STORAGE)', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  await n.deliver('napplet:monitor-globe/open', { monitor: other });
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', other);
  await page.waitForTimeout(500);
  await page.reload();
  const again = page.frameLocator('iframe[data-testid="napplet"]');
  await again.locator('html[data-ready="true"]').waitFor({ state: 'attached', timeout: 15_000 });
  await expect(again.getByTestId('selected')).toHaveAttribute('data-monitor', other);
});

test('a report links to relay with the handler hint', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  const first = n.frame.locator('.side-row button[data-link="relay"]').first();
  const url = await first.getAttribute('title');
  await first.click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = await n.sent('intent.invoke');
  const request = invoke.request as { convention: string; payload: { url: string }; handlerHint: { address: string } };
  expect(request.convention).toBe(RELAY);
  expect(request.handlerHint.address).toBe(HINT);
  expect(request.payload.url).toBe(url);
});

test('pause toggles and the controls panel opens', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  await n.frame.getByTestId('pause').click();
  await expect(n.frame.getByTestId('pause')).toHaveAttribute('aria-pressed', 'true');
  await n.frame.getByTestId('gear').click();
  await expect(n.frame.getByTestId('params')).toBeVisible();
});

test('the side list is hidden in the compact tier', async ({ page }) => {
  const n = await open(page, 'monitor-globe', { size: [320, 560] });
  await expect(n.frame.getByTestId('globe')).toBeVisible();
  await expect(n.frame.getByTestId('reports')).toBeHidden();
});

test('a shell without storage refuses it (storage is required)', async ({ page }) => {
  await expect(open(page, 'monitor-globe', { domains: ['outbox', 'intent'] })).rejects.toThrow(/storage/);
});

test('it runs without the optional domains (theme, config)', async ({ page }) => {
  const n = await open(page, 'monitor-globe', { domains: ['storage', 'intent', 'outbox'] });
  await expect(n.frame.getByTestId('globe')).toBeVisible();
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', busiest);
});

test('the indexer relays join the globe controls in one NAP-CONFIG schema, and in the panel', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  await expect.poll(async () => (await n.sent()).filter((m) => m.type.startsWith('config.register')).length).toBe(1);
  const [registration] = (await n.sent()).filter((m) => m.type.startsWith('config.register'));
  const properties = (registration.schema as { properties: Record<string, { type: string }> }).properties;
  expect(properties.indexers.type).toBe('array');
  expect(Object.keys(properties).length).toBeGreaterThan(1);
  await n.frame.getByTestId('gear').click();
  await expect(n.frame.getByTestId('indexer-editor').locator('[data-indexer]')).toHaveCount(3);
});

test('the animation defaults to projectile; fibre is chosen in the panel and remembered', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  const stage = n.frame.getByTestId('stage');
  const mode = n.frame.locator('select[data-param="animation"]');
  await expect(stage).toHaveAttribute('data-animation', 'projectile');
  await n.frame.getByTestId('gear').click();
  await expect(mode).toHaveValue('projectile');
  // pause and let what is in flight land, so every hit after the switch is a fibre ping
  await n.frame.getByTestId('pause').click();
  await page.waitForTimeout(3500);
  const before = await n.frame.locator('.side-row.hit').count();
  await mode.selectOption('fibre');
  await expect(stage).toHaveAttribute('data-animation', 'fibre');
  await n.frame.getByTestId('pause').click();
  // pings land: a report row lights when its pulse reaches the relay
  await expect.poll(() => n.frame.locator('.side-row.hit').count(), { timeout: 10_000 }).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  await page.reload();
  const again = page.frameLocator('iframe[data-testid="napplet"]');
  await again.locator('html[data-ready="true"]').waitFor({ state: 'attached', timeout: 15_000 });
  await expect(again.getByTestId('stage')).toHaveAttribute('data-animation', 'fibre');
  await expect(again.locator('select[data-param="animation"]')).toHaveValue('fibre');
});

test('the animation is a string enum in the NAP-CONFIG schema', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  await expect.poll(async () => (await n.sent()).filter((m) => m.type.startsWith('config.register')).length).toBe(1);
  const [registration] = (await n.sent()).filter((m) => m.type.startsWith('config.register'));
  const properties = (registration.schema as { properties: Record<string, { type: string; enum?: string[]; default?: unknown }> }).properties;
  expect(properties.animation).toMatchObject({ type: 'string', enum: ['projectile', 'fibre'], default: 'projectile' });
});

// Fibre mode for the PR: the faint network and the pings riding it, saved to
// monitor-globe/screenshots/fibre-<frame>-<scheme>.png as harness/tests/frames.spec.ts does.
for (const [frame, size] of [['regular', [900, 600]], ['wide', [1600, 1000]]] as const) {
  for (const scheme of ['dark', 'light'] as const) {
    test(`fibre mode at ${frame}, ${scheme}`, async ({ page }) => {
      const n = await open(page, 'monitor-globe', { size: [...size], scheme });
      await n.frame.getByTestId('gear').click();
      await n.frame.locator('select[data-param="animation"]').selectOption('fibre');
      // regular keeps the controls open, to show the switch; wide shows the globe alone
      if (frame === 'wide') await n.frame.getByTestId('gear').click();
      await expect(n.frame.getByTestId('stage')).toHaveAttribute('data-animation', 'fibre');
      await page.waitForTimeout(2500);
      await page.screenshot({ path: new URL(`../screenshots/fibre-${frame}-${scheme}.png`, import.meta.url).pathname });
    });
  }
}
