import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const HINT = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay-list';

test('it draws the hosting treemap and concentration from the fixtures', async ({ page }) => {
  const n = await open(page, 'relay-hosting');
  await expect(n.frame.getByTestId('hhi')).toContainText(/\d{3,}/);
  await expect(n.frame.getByTestId('hhi')).toContainText(/concentrated/);
  await expect(n.frame.getByTestId('top')).toContainText(/Cloudflare/);
  await expect(n.frame.getByTestId('half')).toContainText(/\d/);
  expect(await n.frame.locator('.tm .cell').count()).toBeGreaterThan(5);
  await expect(n.frame.locator('.tm .cell').first()).toContainText('Cloudflare');
});

test('a cell opens relay-list filtered by isp, and country mode by country', async ({ page }) => {
  const n = await open(page, 'relay-hosting');
  await n.frame.locator('.tm button.cell').first().click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  let sent = (await n.sent('intent.invoke')).at(-1) as Record<string, any>;
  expect(sent.request.convention).toBe('napplet:relay-list/open');
  expect(sent.request.payload).toEqual({ isp: 'Cloudflare, Inc.' });
  expect(sent.request.handlerHint.address).toBe(HINT);

  await n.frame.locator('.seg button[data-value="country"]').click();
  await n.frame.locator('.tm button.cell').first().click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(1);
  sent = (await n.sent('intent.invoke')).at(-1) as Record<string, any>;
  expect(sent.request.payload).toEqual({ country: expect.stringMatching(/^[A-Z]{2}$/) });
});

test('its open intent applies the network param', async ({ page }) => {
  const n = await open(page, 'relay-hosting');
  const before = await n.frame.getByTestId('count').textContent();
  await n.deliver('napplet:relay-hosting/open', { network: 'tor' });
  await expect(n.frame.locator('.seg[aria-label="Network"] button[data-value="tor"]')).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => `${await n.frame.getByTestId('status').textContent()}|${await n.frame.getByTestId('count').textContent()}`)
    .not.toBe(`|${before}`);
});

test('storage remembers the grouping across reload', async ({ page }) => {
  let n = await open(page, 'relay-hosting');
  await n.frame.locator('.seg button[data-value="asn"]').click();
  await expect(n.frame.locator('.tm .cell').first()).toContainText('AS13335');
  await page.waitForTimeout(500);
  n = await open(page, 'relay-hosting');
  await expect(n.frame.locator('.seg button[data-value="asn"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.locator('.tm .cell').first()).toContainText('AS13335');
});

test('without intent, cells are plain text', async ({ page }) => {
  const n = await open(page, 'relay-hosting', { domains: ['outbox'] });
  await expect(n.frame.locator('.tm .cell').first()).toContainText('Cloudflare');
  expect(await n.frame.locator('.tm button.cell').count()).toBe(0);
  expect(await n.sent('intent.invoke')).toHaveLength(0);
});
