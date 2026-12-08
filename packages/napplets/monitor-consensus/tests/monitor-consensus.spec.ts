// monitor-consensus in the test shell, on the NIP-66 fixtures.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const ADDRESS = (to: string) => `35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:${to}`;

test('renders the region grid and the agreement matrix from fixtures', async ({ page }) => {
  const n = await open(page, 'monitor-consensus');
  await expect(n.frame.getByTestId('heat').locator('td[data-cell]').first()).toBeVisible();
  await expect(n.frame.getByTestId('agreement').locator('td[data-cell]')).not.toHaveCount(0);
  await expect(n.frame.getByText(/relays watched by ≥2 monitors: \d+/)).toBeVisible();
});

test('a heat cell lists its relays, each a link to relay', async ({ page }) => {
  const n = await open(page, 'monitor-consensus');
  await n.frame.getByTestId('heat').locator('td[data-cell][style*="cursor:pointer"]').first().click();
  const first = n.frame.getByTestId('detail').locator('button[data-link="relay"]').first();
  await expect(first).toBeVisible();
  await first.click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = await n.sent('intent.invoke');
  expect(JSON.stringify(invoke)).toContain(ADDRESS('relay'));
});

test('monitor labels link to monitor', async ({ page }) => {
  const n = await open(page, 'monitor-consensus');
  await n.frame.getByTestId('agreement').locator('button[data-link="monitor"]').first().click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = await n.sent('intent.invoke');
  expect(JSON.stringify(invoke)).toContain(ADDRESS('monitor'));
  expect(JSON.stringify(invoke)).toContain('pubkey');
});

test('an agreement cell shows the pair and its disputed relays', async ({ page }) => {
  const n = await open(page, 'monitor-consensus');
  await n.frame.getByTestId('agreement').locator('td[data-cell="0,1"]').click();
  await expect(n.frame.getByTestId('detail')).toContainText(/disputed by .+ of \d+/);
});

test('its open intent applies network', async ({ page }) => {
  const n = await open(page, 'monitor-consensus');
  await n.deliver('napplet:monitor-consensus/open', { network: 'tor' });
  await expect(n.frame.locator('.seg button[data-value="tor"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => JSON.stringify(await n.sent('outbox.query'))).toContain('"tor"');
});

test('storage remembers the network across reload', async ({ page }) => {
  let n = await open(page, 'monitor-consensus');
  await n.frame.locator('.seg button[data-value=""]').click();
  await page.waitForTimeout(600);
  n = await open(page, 'monitor-consensus');
  await expect(n.frame.locator('.seg button[data-value=""]')).toHaveAttribute('aria-pressed', 'true');
});

test('without intent, links render as plain text', async ({ page }) => {
  const n = await open(page, 'monitor-consensus', { domains: ['outbox'] });
  await expect(n.frame.getByTestId('agreement').locator('span.lnk').first()).toBeVisible();
  await expect(n.frame.locator('button[data-link]')).toHaveCount(0);
});

test('a shell without outbox refuses it', async ({ page }) => {
  await expect(open(page, 'monitor-consensus', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});
