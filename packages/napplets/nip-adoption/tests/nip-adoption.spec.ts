// nip-adoption in the test shell: bars from the NIP-66 fixtures, the share /
// count toggle, its open intent, a bar opening relay-list?nip=, remembered
// settings, and a shell with outbox only.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const RELAY_LIST = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay-list';

test('bars render from the fixtures, most supported first', async ({ page }) => {
  const n = await open(page, 'nip-adoption');
  const bars = n.frame.locator('[data-testid="bars"] g[data-label]');
  await expect(bars.first()).toBeVisible();
  expect(await bars.count()).toBeGreaterThan(10);
  await expect(n.frame.getByTestId('count')).toContainText(/\d+ NIPs seen/);
  await expect(bars.first()).toHaveAttribute('data-label', 'NIP-01');
  await expect(bars.first().locator('text').last()).toHaveText(/^\d+%$/);
});

test('count mode shows relay counts and is remembered across reload', async ({ page }) => {
  const n = await open(page, 'nip-adoption');
  await n.frame.getByRole('button', { name: 'count', exact: true }).click();
  const first = n.frame.locator('[data-testid="bars"] g[data-label]').first();
  await expect(first.locator('text').last()).toHaveText(/^\d+$/);
  await n.frame.getByRole('button', { name: 'tor', exact: true }).click();
  await page.waitForTimeout(500);
  const sets = await n.sent('storage.set');
  expect(sets.length).toBeGreaterThan(0);
  await page.reload();
  await page.waitForFunction(() => window.harness !== undefined);
  await n.frame.locator('html[data-ready="true"]').waitFor({ state: 'attached' });
  await expect(n.frame.getByRole('button', { name: 'count', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.getByRole('button', { name: 'tor', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('its open intent applies the network', async ({ page }) => {
  const n = await open(page, 'nip-adoption');
  const before = await n.frame.getByTestId('count').textContent();
  await n.deliver('napplet:nip-adoption/open', { network: 'tor' });
  await expect(n.frame.getByRole('button', { name: 'tor', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await n.deliver('napplet:nip-adoption/open', { network: 'nonsense' });
  await expect(n.frame.getByRole('button', { name: 'tor', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await n.deliver('napplet:nip-adoption/open', { network: '' });
  await expect(n.frame.getByRole('button', { name: 'all', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(before).toMatch(/NIPs seen/);
});

test('a bar opens relay-list with its NIP and network', async ({ page }) => {
  const n = await open(page, 'nip-adoption');
  await n.frame.locator('[data-testid="bars"] g[data-label="NIP-11"] rect').click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = (await n.sent('intent.invoke')) as unknown as { request: { convention: string; payload: Record<string, string>; handlerHint: { address: string } } }[];
  expect(invoke.request.convention).toBe('napplet:relay-list/open');
  expect(invoke.request.payload).toEqual({ network: 'clearnet', nip: '11' });
  expect(invoke.request.handlerHint.address).toBe(RELAY_LIST);
});

test('with outbox only, bars render but do not link', async ({ page }) => {
  const n = await open(page, 'nip-adoption', { domains: ['outbox'] });
  const bar = n.frame.locator('[data-testid="bars"] g[data-label="NIP-11"]');
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveAttribute('role', 'link');
  await bar.locator('rect').click();
  await page.waitForTimeout(300);
  expect(await n.sent('intent.invoke')).toHaveLength(0);
});

test('a shell without outbox refuses it', async ({ page }) => {
  await expect(open(page, 'nip-adoption', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});

test('empty relays say so in one line', async ({ page }) => {
  const n = await open(page, 'nip-adoption', { empty: true });
  await expect(n.frame.getByTestId('status')).toContainText(/no NIPs reported/);
});
