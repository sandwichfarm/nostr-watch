// relay-isp in the test shell: providers from the NIP-66 fixtures, its open
// intent (network, country chip), links to relay-list, remembered sort, and
// no intent → plain text.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const RELAY_LIST = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay-list';
const rows = '[data-testid="table"] tbody tr[data-key]';

test('it groups the reported relays by provider, with their AS', async ({ page }) => {
  const n = await open(page, 'relay-isp');
  await expect(n.frame.locator(rows).first()).toHaveAttribute('data-key', 'Cloudflare, Inc.');
  await expect(n.frame.locator(rows).first()).toContainText('AS13335');
  await expect(n.frame.getByTestId('count')).toContainText(/\d+ providers/);
});

test('its open intent narrows to a country, shown as a removable chip', async ({ page }) => {
  const n = await open(page, 'relay-isp');
  const all = await n.frame.getByTestId('count').textContent();
  await n.deliver('napplet:relay-isp/open', { country: 'de', network: 'clearnet' });
  await expect(n.frame.locator('.chip[data-chip="country"]')).toContainText('DE');
  await expect(n.frame.locator('.seg button[data-value="clearnet"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.getByTestId('count')).not.toHaveText(all!);
  await expect(n.frame.locator(rows).first().locator('td').last()).toContainText('Germany');
  await n.frame.locator('.chip[data-chip="country"] button').click();
  await expect(n.frame.locator('.chip')).toHaveCount(0);
});

test('a provider opens relay-list with it, and the country when narrowed', async ({ page }) => {
  const n = await open(page, 'relay-isp');
  await n.deliver('napplet:relay-isp/open', { country: 'US' });
  await expect(n.frame.locator('.chip[data-chip="country"]')).toBeVisible();
  await n.frame.locator(rows).first().locator('button[data-link="relay-list"]').click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = (await n.sent('intent.invoke')) as { type: string; [key: string]: any }[];
  expect(invoke.request.convention).toBe('napplet:relay-list/open');
  expect(invoke.request.payload).toEqual({ isp: 'Cloudflare, Inc.', country: 'US' });
  expect(invoke.request.handlerHint.address).toBe(RELAY_LIST);
});

test('the sort order is remembered across a reload', async ({ page }) => {
  let n = await open(page, 'relay-isp');
  await n.frame.locator('th[data-key="open"]').click();
  await expect(n.frame.locator('th[data-key="open"]')).toHaveAttribute('aria-sort', 'descending');
  await page.waitForTimeout(600);
  n = await open(page, 'relay-isp');
  await expect(n.frame.locator('th[data-key="open"]')).toHaveAttribute('aria-sort', 'descending');
});

test('without intent, providers are plain text', async ({ page }) => {
  const n = await open(page, 'relay-isp', { domains: ['outbox'] });
  await expect(n.frame.locator(rows).first()).toBeVisible();
  await expect(n.frame.locator('button[data-link]')).toHaveCount(0);
  await expect(n.frame.locator(rows).first().locator('span.lnk')).toHaveText('Cloudflare, Inc.');
});

test('without outbox it is refused', async ({ page }) => {
  await expect(open(page, 'relay-isp', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});
