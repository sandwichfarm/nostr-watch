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
