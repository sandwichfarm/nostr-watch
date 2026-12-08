// relay-policy in the test shell: stacked requirement bars from the fixtures,
// its open intent (network), links to relay-list, and the remembered grouping.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

interface Invoke { request: { convention: string; payload: Record<string, string>; handlerHint: { address: string } } }
const RELAY_LIST = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay-list';

test('renders requirement bars per software from the fixtures', async ({ page }) => {
  const n = await open(page, 'relay-policy');
  await expect(n.frame.locator('.row').first()).toBeVisible();
  expect(await n.frame.locator('.row').count()).toBeGreaterThan(3);
  await expect(n.frame.locator('[data-group="strfry"]')).toBeVisible();
  await expect(n.frame.getByTestId('count')).toContainText(/\d{3} relays/);
  // the fixtures carry auth and payment flags
  expect(await n.frame.locator('.segm[data-kind="auth"]').count()).toBeGreaterThan(0);
  expect(await n.frame.locator('.segm[data-kind="payment"]').count()).toBeGreaterThan(0);
});

test('its open intent applies network as a removable chip', async ({ page }) => {
  const n = await open(page, 'relay-policy');
  await expect(n.frame.locator('.row').first()).toBeVisible();
  const before = await n.frame.getByTestId('count').textContent();
  await n.deliver('napplet:relay-policy/open', { network: 'tor' });
  await expect(n.frame.locator('[data-chip="network"]')).toContainText('tor');
  await expect(n.frame.getByTestId('count')).not.toHaveText(before!);
  await n.frame.locator('[data-chip="network"] button').click();
  await expect(n.frame.locator('[data-chip="network"]')).toHaveCount(0);
  await expect(n.frame.getByTestId('count')).toHaveText(before!);
});

test('a segment opens relay-list with software and requires', async ({ page }) => {
  const n = await open(page, 'relay-policy');
  await n.frame.locator('[data-group="strfry"] .segm[data-kind="auth"]').click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = (await n.sent('intent.invoke')) as unknown as Invoke[];
  expect(invoke.request.convention).toBe('napplet:relay-list/open');
  expect(invoke.request.payload).toEqual({ software: 'strfry', requires: 'auth' });
  expect(invoke.request.handlerHint.address).toBe(RELAY_LIST);
});

test('by country links with country and requires', async ({ page }) => {
  const n = await open(page, 'relay-policy');
  await n.frame.locator('.seg button[data-value="country"]').click();
  const seg = n.frame.locator('.row:not([data-group="—"]) .segm[data-kind="open"]').first();
  await seg.click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = (await n.sent('intent.invoke')) as unknown as Invoke[];
  expect(invoke.request.payload.requires).toBe('open');
  expect(invoke.request.payload.country).toMatch(/^[A-Z]{2}$/);
  expect(invoke.request.handlerHint.address).toBe(RELAY_LIST);
});

test('remembers the grouping across reload', async ({ page }) => {
  let n = await open(page, 'relay-policy');
  await n.frame.locator('.seg button[data-value="network"]').click();
  await expect(n.frame.locator('[data-group="clearnet"]')).toBeVisible();
  await page.waitForTimeout(600);
  n = await open(page, 'relay-policy');
  await expect(n.frame.locator('[data-group="clearnet"]')).toBeVisible();
  await expect(n.frame.locator('.seg button[data-value="network"]')).toHaveAttribute('aria-pressed', 'true');
});

test('without intent, segments are plain and nothing is invoked', async ({ page }) => {
  const n = await open(page, 'relay-policy', { domains: ['outbox'] });
  await expect(n.frame.locator('.row').first()).toBeVisible();
  expect(await n.frame.locator('button.segm').count()).toBe(0);
  expect(await n.frame.locator('span.segm').count()).toBeGreaterThan(0);
  expect(await n.sent('intent.invoke')).toHaveLength(0);
});

test('a shell without outbox refuses it', async ({ page }) => {
  await expect(open(page, 'relay-policy', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});
