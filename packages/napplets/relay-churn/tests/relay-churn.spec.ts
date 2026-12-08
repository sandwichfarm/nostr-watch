import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const HINT = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay';

test('it bins the fixture deltas and lists them newest first', async ({ page }) => {
  const n = await open(page, 'relay-churn');
  await expect(n.frame.getByTestId('chart')).toContainText(/changes per hour · \d+/);
  await expect(n.frame.locator('.feed .row').first()).toBeVisible();
  expect(await n.frame.locator('.feed .row').count()).toBeGreaterThan(50);
  await expect(n.frame.locator('.feed .row .bad').first()).toBeVisible();
  const queries = await n.sent('outbox.query');
  expect(JSON.stringify(queries)).toContain('1066');
});

test('a feed entry links to relay with a handler hint', async ({ page }) => {
  const n = await open(page, 'relay-churn');
  const first = n.frame.locator('.feed .row').first();
  const url = await first.getAttribute('data-url');
  await first.locator('button.lnk').click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [sent] = await n.sent('intent.invoke');
  const text = JSON.stringify(sent);
  expect(text).toContain(HINT);
  expect((sent as unknown as { request: { convention: string; payload: { url: string } } }).request).toMatchObject({ convention: "napplet:relay/open", payload: { url } });
});

test('its open intent applies the network as a removable chip', async ({ page }) => {
  const n = await open(page, 'relay-churn');
  await n.deliver('napplet:relay-churn/open', { network: 'tor' });
  await expect(n.frame.locator('[data-chip="network"]')).toContainText('tor');
  await expect(n.frame.getByTestId('status')).toContainText('on tor');
  await n.frame.locator('[data-chip="network"] button').click();
  await expect(n.frame.locator('[data-chip="network"]')).toHaveCount(0);
  await expect(n.frame.locator('.feed .row').first()).toBeVisible();
});

test('the window and mode are remembered across a reload', async ({ page }) => {
  const n = await open(page, 'relay-churn');
  await n.frame.locator('.seg button[data-value="6h"]').click();
  await n.frame.locator('.seg button[data-value="rtt"]').click();
  await expect(n.frame.getByTestId('chart')).toContainText('rtt shifts per hour');
  await page.waitForTimeout(500);
  await page.reload();
  const again = await open(page, 'relay-churn');
  await expect(again.frame.locator('.seg button[data-value="6h"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(again.frame.locator('.seg button[data-value="rtt"]')).toHaveAttribute('aria-pressed', 'true');
});

test('without intent, relays are plain text', async ({ page }) => {
  const n = await open(page, 'relay-churn', { domains: ['outbox'] });
  await expect(n.frame.locator('.feed .row').first()).toBeVisible();
  await expect(n.frame.locator('.feed button.lnk')).toHaveCount(0);
  await expect(n.frame.locator('.feed span.lnk').first()).toBeVisible();
});

test('with no deltas it says so in one line', async ({ page }) => {
  const n = await open(page, 'relay-churn', { empty: true });
  await expect(n.frame.getByTestId('status')).toContainText('No changes in the last');
});
