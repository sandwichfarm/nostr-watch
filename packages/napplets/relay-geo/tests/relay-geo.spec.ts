// relay-geo in the test shell: countries from the NIP-66 fixtures, its open
// intent, links to relay-list by country code, remembered sort, and no
// intent → plain text.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const RELAY_LIST = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay-list';
const rows = '[data-testid="table"] tbody tr[data-key]';

test('it groups the reported relays by country, largest first', async ({ page }) => {
  const n = await open(page, 'relay-geo');
  await expect(n.frame.locator(rows).first()).toHaveAttribute('data-key', 'US');
  await expect(n.frame.locator(rows).first()).toContainText('United States of America');
  await expect(n.frame.getByTestId('count')).toContainText(/\d+ countries/);
});

test('its open intent picks the network', async ({ page }) => {
  const n = await open(page, 'relay-geo');
  await expect(n.frame.locator(rows).first()).toBeVisible();
  await n.deliver('napplet:relay-geo/open', { network: 'tor' });
  await expect(n.frame.locator('.seg button[data-value="tor"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.getByTestId('count')).toHaveText(/^1 countries$/);
});

test('a country opens relay-list with its code', async ({ page }) => {
  const n = await open(page, 'relay-geo');
  await n.frame.locator(`${rows}[data-key="DE"] button[data-link="relay-list"]`).click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = (await n.sent('intent.invoke')) as { type: string; [key: string]: any }[];
  expect(invoke.request.convention).toBe('napplet:relay-list/open');
  expect(invoke.request.payload).toEqual({ country: 'DE' });
  expect(invoke.request.handlerHint.address).toBe(RELAY_LIST);
});

test('the sort order is remembered across a reload', async ({ page }) => {
  let n = await open(page, 'relay-geo');
  await n.frame.locator('th[data-key="label"]').click();
  await expect(n.frame.locator('th[data-key="label"]')).toHaveAttribute('aria-sort', 'ascending');
  await page.waitForTimeout(600);
  n = await open(page, 'relay-geo');
  await expect(n.frame.locator('th[data-key="label"]')).toHaveAttribute('aria-sort', 'ascending');
});

test('without intent, countries are plain text', async ({ page }) => {
  const n = await open(page, 'relay-geo', { domains: ['outbox'] });
  await expect(n.frame.locator(rows).first()).toBeVisible();
  await expect(n.frame.locator('button[data-link]')).toHaveCount(0);
  await expect(n.frame.locator(rows).first().locator('span.lnk')).toContainText('US');
});

test('without outbox it is refused', async ({ page }) => {
  await expect(open(page, 'relay-geo', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});
