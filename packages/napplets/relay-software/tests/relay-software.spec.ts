// relay-software in the test shell: groups from the NIP-66 fixtures, its open
// intent, links to relay-list, remembered sort, and no intent → plain text.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const RELAY_LIST = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay-list';

test('it groups the reported relays by software, largest first', async ({ page }) => {
  const n = await open(page, 'relay-software');
  const first = n.frame.locator('tbody tr[data-key]').first();
  await expect(first).toBeVisible();
  await expect(n.frame.getByTestId('count')).toContainText(/\d+ software/);
  await expect(n.frame.locator('tbody tr[data-key="strfry"]')).toBeVisible();
  await expect(first).toHaveAttribute('data-key', 'strfry');
  await expect(first.locator('td').nth(2)).toContainText('%');
});

test('its open intent picks the network', async ({ page }) => {
  const n = await open(page, 'relay-software');
  await expect(n.frame.locator('tbody tr[data-key]').first()).toBeVisible();
  await n.deliver('napplet:relay-software/open', { network: 'tor' });
  await expect(n.frame.locator('.seg button[data-value="tor"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.getByTestId('count')).toHaveText(/^1 software$/);
});

test('a software opens relay-list with it', async ({ page }) => {
  const n = await open(page, 'relay-software');
  await n.frame.locator('tbody tr[data-key="strfry"] button[data-link="relay-list"]').click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = (await n.sent('intent.invoke')) as { type: string; [key: string]: any }[];
  expect(invoke.request.convention).toBe('napplet:relay-list/open');
  expect(invoke.request.payload).toEqual({ software: 'strfry' });
  expect(invoke.request.handlerHint.address).toBe(RELAY_LIST);
});

test('the sort order is remembered across a reload', async ({ page }) => {
  let n = await open(page, 'relay-software');
  await n.frame.locator('th[data-key="label"]').click();
  await expect(n.frame.locator('th[data-key="label"]')).toHaveAttribute('aria-sort', 'ascending');
  await page.waitForTimeout(600);
  n = await open(page, 'relay-software');
  await expect(n.frame.locator('th[data-key="label"]')).toHaveAttribute('aria-sort', 'ascending');
});

test('without intent, software names are plain text', async ({ page }) => {
  const n = await open(page, 'relay-software', { domains: ['outbox'] });
  await expect(n.frame.locator('tbody tr[data-key="strfry"]')).toBeVisible();
  await expect(n.frame.locator('button[data-link]')).toHaveCount(0);
  await expect(n.frame.locator('tbody tr[data-key="strfry"] span.lnk')).toHaveText('strfry');
});

test('without outbox it is refused', async ({ page }) => {
  await expect(open(page, 'relay-software', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});
