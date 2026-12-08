// The monitor globe in the test shell: a canvas, the default monitor, the
// open intent, the remembered selection, and links to `relay`.

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

type Ev = { kind: number; pubkey: string; tags: string[][] };
const events = JSON.parse(readFileSync(new URL('../../harness/fixtures/nip66.json', import.meta.url), 'utf8')) as Ev[];
const geo = [...new Set(events.filter((e) => e.kind === 10166 && e.tags.some((t) => t[0] === 'g' && t[1])).map((e) => e.pubkey))];
const counts = new Map(geo.map((pk) => [pk, new Set(events.filter((e) => e.kind === 30166 && e.pubkey === pk).map((e) => e.tags.find((t) => t[0] === 'd')?.[1])).size]));
const busiest = [...counts].sort((a, b) => b[1] - a[1])[0][0];
const other = [...counts].filter(([pk, n]) => pk !== busiest && n > 0).sort((a, b) => b[1] - a[1])[0][0];
const RELAY = 'napplet:relay/open';
const HINT = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay';

test('a globe canvas renders with the busiest geo monitor selected and its reports listed', async ({ page }) => {
  const n = await open(page, 'monitor-globe');
  await expect(n.frame.getByTestId('globe')).toBeVisible();
  await expect(n.frame.getByTestId('selected')).toHaveAttribute('data-monitor', busiest);
  await expect(n.frame.getByTestId('hint')).toContainText(`${geo.length} monitors with geo`);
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
