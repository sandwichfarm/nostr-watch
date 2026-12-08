// relay-list in the test shell: rows from the fixtures, its open intent as
// chips, links to relay, remembered sort and chips, and a shell without intent.

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { open } from '../../harness/napplet.ts';

const ADDRESS = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay';
const rowcount = async (n: Awaited<ReturnType<typeof open>>) => Number(await n.frame.getByTestId('table').getAttribute('aria-rowcount'));

test('it lists the relays the monitors report', async ({ page }) => {
  const n = await open(page, 'relay-list');
  await expect(n.frame.getByTestId('count')).toContainText(/\d{3} relays/);
  expect(await rowcount(n)).toBeGreaterThan(300);
  await expect(n.frame.locator('tbody tr[data-key]').first()).toBeVisible();
  expect((await n.sent('outbox.query')).length).toBeGreaterThan(0);
});

test('its open intent applies params as removable chips', async ({ page }) => {
  const n = await open(page, 'relay-list');
  const all = await rowcount(n);
  await n.deliver('napplet:relay-list/open', { software: 'strfry', country: 'US' });
  const chips = n.frame.getByTestId('chips');
  await expect(chips.locator('[data-chip="software"]')).toContainText('strfry');
  await expect(chips.locator('[data-chip="country"]')).toContainText('US');
  const both = await rowcount(n);
  expect(both).toBeGreaterThan(0);
  expect(both).toBeLessThan(124);
  await expect(n.frame.locator('tbody tr[data-key]').first().locator('td').nth(5)).toHaveText('US');
  await chips.locator('[data-chip="country"] button').click();
  await expect(chips.locator('[data-chip]')).toHaveCount(1);
  expect(await rowcount(n)).toBe(124);
  // a new intent replaces the whole view
  await n.deliver('napplet:relay-list/open', { network: 'tor' });
  await expect(chips.locator('[data-chip]')).toHaveCount(0);
  await expect(n.frame.locator('.seg button[data-value="tor"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await rowcount(n)).toBeLessThan(all);
});

test('nip, monitor and requires params filter too', async ({ page }) => {
  const n = await open(page, 'relay-list');
  await n.deliver('napplet:relay-list/open', { requires: 'payment' });
  await expect(n.frame.getByTestId('count')).toHaveText('13 relays');
  await n.deliver('napplet:relay-list/open', { nip: '50' });
  await expect(n.frame.locator('[data-chip="nip"]')).toBeVisible();
  expect(await rowcount(n)).toBeGreaterThan(0);
  const events: { kind: number; pubkey: string }[] = JSON.parse(readFileSync(join(import.meta.dirname, '../../harness/fixtures/nip66.json'), 'utf8'));
  const monitor = events.find((e) => e.kind === 30166 && e.pubkey.startsWith('0bffd9b5'))!.pubkey;
  await n.deliver('napplet:relay-list/open', { monitor });
  await expect(n.frame.locator(`[data-chip="monitor"] [data-who="${monitor}"]`)).toBeVisible();
  await expect(n.frame.getByTestId('count')).toHaveText('144 relays');
});

test('the url link and an activated row invoke relay with its handler hint', async ({ page }) => {
  const n = await open(page, 'relay-list');
  const first = n.frame.locator('tbody tr[data-key]').first();
  const url = await first.getAttribute('data-key');
  await first.locator('button[data-link="relay"]').click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(1);
  await first.dblclick();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(2);
  for (const sent of await n.sent('intent.invoke')) {
    const request = sent.request as { convention: string; payload: { url: string }; handlerHint: { address: string } };
    expect(request.convention).toBe('napplet:relay/open');
    expect(request.payload.url).toBe(url);
    expect(request.handlerHint.address).toBe(ADDRESS);
  }
});

test('storage remembers sort and chips across reload', async ({ page }) => {
  const n = await open(page, 'relay-list');
  await n.frame.locator('th[data-key="nips"]').click();
  await n.deliver('napplet:relay-list/open', { software: 'haven' });
  await expect(n.frame.locator('[data-chip="software"]')).toBeVisible();
  await page.waitForTimeout(600); // prefs writes are debounced
  const again = await open(page, 'relay-list');
  await expect(again.frame.locator('th[data-key="nips"]')).toHaveAttribute('aria-sort', /ending/);
  await expect(again.frame.locator('[data-chip="software"]')).toContainText('haven');
  await expect(again.frame.getByTestId('count')).toHaveText('29 relays');
});

test('chips stay removable at compact and tiny', async ({ page }) => {
  for (const size of [[320, 560], [200, 160]] as [number, number][]) {
    const n = await open(page, 'relay-list', { size });
    await n.deliver('napplet:relay-list/open', { software: 'strfry', isp: 'Cloudflare, Inc.', country: 'US' });
    const chips = n.frame.locator('[data-chip]');
    await expect(chips).toHaveCount(3);
    await n.frame.locator('[data-chip="isp"] button').click();
    await expect(chips).toHaveCount(2);
    const overflow = await n.frame.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test('without intent, links are plain text and rows open nothing', async ({ page }) => {
  const n = await open(page, 'relay-list', { domains: ['outbox'] });
  await expect(n.frame.locator('tbody tr[data-key]').first()).toBeVisible();
  await expect(n.frame.locator('button[data-link]')).toHaveCount(0);
  await expect(n.frame.locator('tbody span.lnk').first()).toBeVisible();
  await n.frame.locator('tbody tr[data-key]').first().dblclick();
  expect(await n.sent('intent.invoke')).toHaveLength(0);
});

test('a shell without outbox refuses it (outbox is required)', async ({ page }) => {
  await expect(open(page, 'relay-list', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});
