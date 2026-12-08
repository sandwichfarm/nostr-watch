// network-pulse in the test shell, over the real NIP-66 fixtures.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';
import { REGISTRY } from '../../kit/registry.ts';

const HUB = 'napplet:network-pulse/open';
const address = (name: string) => `35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:${name}`;
const num = async (text: Promise<string>) => Number((await text).replace(/[^\d]/g, ''));

test('tiles, the report rate and every link render from the fixtures', async ({ page }) => {
  const n = await open(page, 'network-pulse');
  const relays = n.frame.getByTestId('relays');
  await expect(relays.locator('.v')).toHaveText(/^\d{3}/);
  await expect(relays.locator('.s')).toContainText('clearnet');
  await expect(n.frame.getByTestId('monitors').locator('.v')).toHaveText(/^\d{2}$/);
  await expect(n.frame.getByTestId('median').locator('.v')).toContainText('ms');
  await expect(n.frame.getByTestId('nip11').locator('.v')).toHaveText(/%$/);
  await expect(n.frame.getByTestId('host').locator('.v')).not.toHaveText('—');
  await expect(n.frame.getByTestId('live')).toHaveText(/^live/);
  await expect(n.frame.locator('.rate polyline')).toHaveCount(1);
  await expect(n.frame.getByTestId('links').locator('[data-link]')).toHaveCount(REGISTRY['network-pulse'].links.length);
});

test('the network picker filters and is remembered across reloads', async ({ page }) => {
  const n = await open(page, 'network-pulse');
  const all = await num(n.frame.getByTestId('relays').locator('.v').innerText());
  await n.frame.locator('.seg button[data-value="clearnet"]').click();
  await expect.poll(() => num(n.frame.getByTestId('relays').locator('.v').innerText())).toBeLessThan(all);
  await page.waitForTimeout(600); // the save is coalesced
  const again = await open(page, 'network-pulse');
  await expect(again.frame.locator('.seg button[data-value="clearnet"]')).toHaveAttribute('aria-pressed', 'true');
});

test('its open intent applies network', async ({ page }) => {
  const n = await open(page, 'network-pulse');
  await n.deliver(HUB, { network: 'tor' });
  await expect(n.frame.locator('.seg button[data-value="tor"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.getByTestId('relays').locator('.s')).toHaveText(/^(tor \d+|none)$/);
});

test('a link opens the napplet with the network, hinting at the nostr.watch napplet', async ({ page }) => {
  const n = await open(page, 'network-pulse');
  await n.deliver(HUB, { network: 'clearnet' });
  await n.frame.getByTestId('links').locator('[data-link="relay-list"]').click();
  await n.frame.getByTestId('links').locator('[data-link="report-globe"]').click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(2);
  type Invoke = { request: { convention: string; payload?: Record<string, string>; handlerHint: { address: string } } };
  const [list, globe] = (await n.sent('intent.invoke')) as unknown as Invoke[];
  expect(list.request.convention).toBe('napplet:relay-list/open');
  expect(list.request.payload).toEqual({ network: 'clearnet' });
  expect(list.request.handlerHint.address).toBe(address('relay-list'));
  expect(globe.request.convention).toBe('napplet:report-globe/open');
  expect(globe.request.handlerHint.address).toBe(address('report-globe'));
});

test('tiny frame: one number and the sparkline', async ({ page }) => {
  const n = await open(page, 'network-pulse', { size: [200, 160] });
  await expect(n.frame.getByTestId('tiny-online')).toHaveText(/^\d+ \/ \d+$/);
  await expect(n.frame.locator('.tiny polyline')).toBeVisible();
  await expect(n.frame.getByTestId('tiles')).toBeHidden();
});

test('without intent or storage, links are plain text and it still reads', async ({ page }) => {
  const n = await open(page, 'network-pulse', { domains: ['outbox'] });
  await expect(n.frame.getByTestId('relays').locator('.v')).toHaveText(/^\d{3}/);
  await expect(n.frame.getByTestId('links').locator('span.lnk')).toHaveCount(REGISTRY['network-pulse'].links.length);
  await expect(n.frame.locator('[data-link]')).toHaveCount(0);
});

test('a shell without outbox refuses it', async ({ page }) => {
  await expect(open(page, 'network-pulse', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});

test('empty relays: one inline line, no crash', async ({ page }) => {
  const n = await open(page, 'network-pulse', { empty: true });
  await expect(n.frame.getByTestId('status')).toHaveText(/No relay reports yet/);
});
