// Monitors in the test shell: the fixtures' monitors render with dots and
// relay counts, its open intent picks a network, links go through
// intent.invoke with the nostr.watch handler hint, the network survives a
// reload (storage), and without intent the links are plain text.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const HINT = (name: string) => `35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:${name}`;
const rows = (n: Awaited<ReturnType<typeof open>>) => n.frame.locator('tbody tr:not(.spacer)');

/** The last intent.invoke as `napplet:<archetype>/open?k=v … hint`. */
async function lastInvoke(n: Awaited<ReturnType<typeof open>>) {
  const sent = await n.sent('intent.invoke');
  const request = (sent.at(-1)?.request ?? {}) as { convention?: string; payload?: Record<string, string>; handlerHint?: { address?: string } };
  const query = new URLSearchParams(request.payload ?? {}).toString();
  return `${request.convention}?${query} ${request.handlerHint?.address}`;
}

test('every monitor renders with a freshness dot and a relay count', async ({ page }) => {
  const n = await open(page, 'monitor-list');
  await expect(n.frame.getByTestId('count')).toHaveText(/^\d{2,} monitors$/);
  await expect(rows(n).first()).toBeVisible();
  expect(await n.frame.locator('.dot[data-fresh="true"]').count()).toBeGreaterThan(0);
  // sorted by relays, most first: the top row reports relays
  const top = Number(await rows(n).first().locator('[data-link="relay-list"]').textContent());
  expect(top).toBeGreaterThan(0);
  expect(await n.frame.locator('[data-link="monitor-globe"]').count()).toBeGreaterThan(0);
  await expect(n.frame.getByText('no geo').first()).toBeVisible();
});

test('its open intent picks the network', async ({ page }) => {
  const n = await open(page, 'monitor-list');
  const all = await n.frame.getByTestId('count').textContent();
  await n.deliver('napplet:monitor-list/open', { network: 'tor' });
  await expect(n.frame.locator('.seg button[data-value="tor"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.getByTestId('count')).not.toHaveText(all!);
  await n.deliver('napplet:monitor-list/open', { network: 'clearnet' });
  await expect(n.frame.locator('.seg button[data-value="clearnet"]')).toHaveAttribute('aria-pressed', 'true');
});

test('links open monitor, relay-list and the globes with the handler hint', async ({ page }) => {
  const n = await open(page, 'monitor-list');
  const first = rows(n).first();
  await first.locator('[data-link="relay-list"]').click();
  await expect.poll(() => lastInvoke(n)).toContain('napplet:relay-list/open?monitor=');
  expect(await lastInvoke(n)).toContain(HINT('relay-list'));

  await first.locator('[data-link="monitor"]').click();
  await expect.poll(() => lastInvoke(n)).toContain('napplet:monitor/open?pubkey=');
  expect(await lastInvoke(n)).toContain(HINT('monitor'));

  const geo = n.frame.locator('tbody tr', { has: n.frame.locator('[data-link="monitor-globe"]') }).first();
  await geo.locator('[data-link="monitor-globe"]').click();
  await expect.poll(() => lastInvoke(n)).toContain('napplet:monitor-globe/open?monitor=');
  expect(await lastInvoke(n)).toContain(HINT('monitor-globe'));
  await geo.locator('[data-link="report-globe"]').click();
  await expect.poll(() => lastInvoke(n)).toContain('napplet:report-globe/open?monitors=');
  expect(await lastInvoke(n)).toContain(HINT('report-globe'));

  // a row (not a link) opens the monitor
  const before = (await n.sent('intent.invoke')).length;
  await first.locator('td').nth(3).click();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(before);
  expect(await lastInvoke(n)).toContain('napplet:monitor/open?pubkey=');
});

test('storage remembers the network across a reload', async ({ page }) => {
  let n = await open(page, 'monitor-list');
  await n.frame.locator('.seg button[data-value="clearnet"]').click();
  await page.waitForTimeout(600);
  n = await open(page, 'monitor-list');
  await expect(n.frame.locator('.seg button[data-value="clearnet"]')).toHaveAttribute('aria-pressed', 'true');
});

test('without intent the links are plain text', async ({ page }) => {
  const n = await open(page, 'monitor-list', { domains: ['outbox'] });
  await expect(rows(n).first()).toBeVisible();
  expect(await n.frame.locator('[data-link]').count()).toBe(0);
  expect(await n.frame.locator('span.lnk').count()).toBeGreaterThan(0);
});

test('a shell with no monitor data says so in one line', async ({ page }) => {
  const n = await open(page, 'monitor-list', { empty: true });
  await expect(n.frame.getByTestId('status')).toHaveText(/no monitor/i);
});
