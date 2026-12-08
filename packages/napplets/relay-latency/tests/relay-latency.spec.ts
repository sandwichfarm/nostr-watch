import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const HINT = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay-list';
const MONITOR = '9bbbb845e5b6c831c29789900769843ab43bb5047abe697870cb50b6fc9bf923';

test('it draws the histogram with a cdf and a p50/p90 readout', async ({ page }) => {
  const n = await open(page, 'relay-latency');
  await expect(n.frame.locator('[data-testid=chart] svg rect').first()).toBeAttached();
  await expect(n.frame.locator('[data-testid=chart] polyline')).toHaveCount(1);
  await expect(n.frame.getByTestId('readout')).toContainText(/p50 open [\d,]+ms · p90 [\d,]+ms/);
  await expect(n.frame.getByTestId('readout')).toContainText(/p50 read/);
});

test('metric toggles and grouping are remembered across reload', async ({ page }) => {
  const n = await open(page, 'relay-latency');
  await n.frame.locator('[data-metric=read]').click();
  await n.frame.locator('[data-metric=write]').click();
  await n.frame.locator('[data-group=region]').click();
  await expect(n.frame.getByTestId('readout')).toContainText(/p50 (NA|SA|EU|AF|AS|OC) open/);
  await page.waitForTimeout(500);
  await page.reload();
  const again = await open(page, 'relay-latency');
  await expect(again.frame.locator('[data-metric=read]')).toHaveAttribute('aria-pressed', 'false');
  await expect(again.frame.locator('[data-metric=write]')).toHaveAttribute('aria-pressed', 'true');
  await expect(again.frame.locator('[data-group=region]')).toHaveAttribute('aria-pressed', 'true');
});

test('its open intent applies network and monitor as removable chips', async ({ page }) => {
  const n = await open(page, 'relay-latency');
  await n.deliver('napplet:relay-latency/open', { network: 'clearnet', monitor: MONITOR });
  await expect(n.frame.locator('[data-chip=network]')).toContainText('clearnet');
  await expect(n.frame.locator('[data-chip=monitor]')).toBeVisible();
  await expect(n.frame.getByTestId('readout')).toContainText(/p50 open/);
  const queries = await n.sent('outbox.query');
  expect(JSON.stringify(queries.at(-1) ?? queries)).toContain(MONITOR);
  await n.frame.locator('[data-chip=network] button').click();
  await expect(n.frame.locator('[data-chip=network]')).toHaveCount(0);
});

test('a bucket opens relay-list with the current filters', async ({ page }) => {
  const n = await open(page, 'relay-latency');
  await n.deliver('napplet:relay-latency/open', { network: 'clearnet' });
  await expect(n.frame.locator('[data-chip=network]')).toBeVisible();
  await expect(n.frame.getByTestId('readout')).toContainText(/p50 open/);
  await n.frame.locator('[data-testid=chart] g[data-bin="0"]').dispatchEvent('click');
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [invoke] = await n.sent('intent.invoke');
  const text = JSON.stringify(invoke);
  expect(text).toContain(HINT);
  expect(invoke).toMatchObject({ request: { convention: 'napplet:relay-list/open', payload: { network: 'clearnet' } } });
});

test('without optional domains the link is plain text and the chart still draws', async ({ page }) => {
  const n = await open(page, 'relay-latency', { domains: ['outbox'] });
  await expect(n.frame.getByTestId('readout')).toContainText(/p50 open/);
  await expect(n.frame.locator('span.lnk')).toHaveText('relay-list');
  await expect(n.frame.locator('button.lnk')).toHaveCount(0);
});
