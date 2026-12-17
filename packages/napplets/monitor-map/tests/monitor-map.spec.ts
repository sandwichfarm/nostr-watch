// The monitor map in the test shell: the map renders, the busiest geo monitor
// is selected, the open intent selects another, and the choice is remembered.

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

type Ev = { kind: number; pubkey: string; created_at: number; tags: string[][] };
const events = JSON.parse(readFileSync(new URL('../../harness/fixtures/nip66.json', import.meta.url), 'utf8')) as Ev[];
const now = Math.max(...events.map((e) => e.created_at)) + 60;
const frequency = (pk: string) => Number(events.find((e) => e.kind === 10166 && e.pubkey === pk)?.tags.find((t) => t[0] === 'frequency')?.[1] ?? 3600) || 3600;
const active = (pk: string) => now - Math.max(...events.filter((e) => e.pubkey === pk).map((e) => e.created_at)) <= 2 * frequency(pk);
const geo = [...new Set(events.filter((e) => e.kind === 10166 && e.tags.some((t) => t[0] === 'g' && t[1])).map((e) => e.pubkey))].filter(active);
const counts = new Map(geo.map((pk) => [pk, new Set(events.filter((e) => e.kind === 30166 && e.pubkey === pk).map((e) => e.tags.find((t) => t[0] === 'd')?.[1])).size]));
const busiest = [...counts].sort((a, b) => b[1] - a[1])[0][0];
const other = [...counts].filter(([pk, n]) => pk !== busiest && n > 0).sort((a, b) => b[1] - a[1])[0][0];

test('a map renders with the busiest geo monitor selected', async ({ page }) => {
  const n = await open(page, 'monitor-map');
  await expect(n.frame.getByTestId('map')).toBeVisible();
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', busiest);
});

test('napplet:monitor-map/open?monitor= selects that monitor', async ({ page }) => {
  const n = await open(page, 'monitor-map');
  await n.deliver('napplet:monitor-map/open', { monitor: other });
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', other);
});

test('the selection is remembered across a reload (NAP-STORAGE)', async ({ page }) => {
  const n = await open(page, 'monitor-map');
  await n.deliver('napplet:monitor-map/open', { monitor: other });
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', other);
  await page.waitForTimeout(500);
  await page.reload();
  const again = page.frameLocator('iframe[data-testid="napplet"]');
  await again.locator('html[data-ready="true"]').waitFor({ state: 'attached', timeout: 15_000 });
  await expect(again.getByTestId('selected')).toHaveAttribute('data-monitor', other);
});

test('light and dark both render', async ({ page }) => {
  for (const scheme of ['dark', 'light'] as const) {
    const n = await open(page, 'monitor-map', { size: [900, 520], scheme });
    await expect(n.frame.getByTestId('map')).toBeVisible();
  }
});

test('a snapshot hours old still shows its monitors (judged as of the newest event)', async ({ page }) => {
  const n = await open(page, 'monitor-map', { snapshot: true });
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', /^[0-9a-f]{64}$/);
});

test('NAP-CONFIG layer=relays: every placed relay and the monitors, no toolbar, legend or scanlines', async ({ page }) => {
  const n = await open(page, 'monitor-map', { snapshot: true, config: { layer: 'relays', toolbar: false, legend: false, texture: false } });
  const placed = new Set(events.filter((e) => e.kind === 30166 && e.tags.some((t) => t[0] === 'g' && t[1])).map((e) => e.tags.find((t) => t[0] === 'd')?.[1])).size;
  const map = n.frame.getByTestId('map');
  await expect(map).toHaveAttribute('data-relays', /^\d+$/);
  expect(Number(await map.getAttribute('data-relays'))).toBeGreaterThan(0);
  expect(Number(await map.getAttribute('data-relays'))).toBeLessThanOrEqual(placed);
  expect(Number(await map.getAttribute('data-monitors'))).toBeGreaterThan(0);
  await expect(n.frame.getByRole('toolbar')).toHaveCount(0);
  await expect(n.frame.locator('.mm-legend')).toHaveCount(0);
  await expect(n.frame.locator('#app.flat')).toHaveCount(1);
});

test('NAP-CONFIG layer=relay: one relay and the located monitors that reported it', async ({ page }) => {
  const placedRelay = events.find((e) => e.kind === 30166 && e.tags.some((t) => t[0] === 'g' && t[1]))!;
  const relay = placedRelay.tags.find((t) => t[0] === 'd')![1];
  const n = await open(page, 'monitor-map', { snapshot: true, config: { layer: 'relay', relay, toolbar: false, legend: false, texture: false } });
  const map = n.frame.getByTestId('map');
  await expect(map).toHaveAttribute('data-relays', '1');
  expect(Number(await map.getAttribute('data-monitors'))).toBeGreaterThan(0);
  await expect(n.frame.locator('#app[data-layer="relay"]')).toHaveCount(1);
});

test('NAP-CONFIG layer=monitors: every located monitor, no relays', async ({ page }) => {
  const located = new Set(events.filter((e) => e.kind === 10166 && e.tags.some((t) => t[0] === 'g' && t[1])).map((e) => e.pubkey)).size;
  const n = await open(page, 'monitor-map', { snapshot: true, config: { layer: 'monitors', toolbar: false, legend: false, texture: false } });
  const map = n.frame.getByTestId('map');
  await expect(map).toHaveAttribute('data-relays', '0');
  // active or not: the monitors layer plots every monitor that publishes a location
  await expect(map).toHaveAttribute('data-monitors', String(located));
  await expect(n.frame.locator('#app[data-layer="monitors"]')).toHaveCount(1);
});

test('NAP-CONFIG layer=reach: the relays one monitor placed, and that monitor', async ({ page }) => {
  const placed = new Set(events.filter((e) => e.kind === 30166 && e.pubkey === busiest && e.tags.some((t) => t[0] === 'g' && t[1])).map((e) => e.tags.find((t) => t[0] === 'd')?.[1])).size;
  const n = await open(page, 'monitor-map', { snapshot: true, config: { layer: 'reach', monitors: busiest, toolbar: false, legend: false, texture: false } });
  const map = n.frame.getByTestId('map');
  await expect(map).toHaveAttribute('data-relays', String(placed));
  await expect(map).toHaveAttribute('data-monitors', '1');
  await expect(n.frame.locator('#app[data-layer="reach"]')).toHaveCount(1);
});

test('NAP-CONFIG layer=reach with places: the host snapshot is what it plots', async ({ page }) => {
  // three relays the napplet's events may not hold, and the monitor placed by the host
  const places = `52.37,4.9,o,wss://one.example/ -33.9,18.42,s,wss://two.example/ 35.68,139.69,x,wss://three.example/ 1,2,o,not-a-relay -26.2,28.05,m,${busiest}`;
  const n = await open(page, 'monitor-map', { snapshot: true, config: { layer: 'reach', monitors: busiest, places, toolbar: false, legend: false, texture: false } });
  const map = n.frame.getByTestId('map');
  await expect(map).toHaveAttribute('data-relays', '3');
  await expect(map).toHaveAttribute('data-monitors', '1');
  await expect(n.frame.locator('#app[data-layer="reach"]')).toHaveCount(1);
});

test('NAP-CONFIG layer=reach with places and no monitors: just those relays (an operator map)', async ({ page }) => {
  const places = `40.82,-74.46,o,wss://one.example/ 52.37,4.9,x,wss://two.example/ -26.2,28.05,m,${busiest}`;
  const n = await open(page, 'monitor-map', { snapshot: true, config: { layer: 'reach', places, toolbar: false, legend: false, texture: false } });
  const map = n.frame.getByTestId('map');
  await expect(map).toHaveAttribute('data-relays', '2');
  // no monitors were asked for, so the host's monitor place is not drawn
  await expect(map).toHaveAttribute('data-monitors', '0');
  await expect(map).toHaveAttribute('aria-label', 'map of these relays');
  await expect(n.frame.locator('#app[data-layer="reach"]')).toHaveCount(1);
});
