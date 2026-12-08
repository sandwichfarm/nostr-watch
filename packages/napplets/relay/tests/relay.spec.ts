// relay in the test shell: the picker, its own open intent, the vitals from
// the fixtures, the remembered relay, and a shell without intent or storage.

import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { open, SIZES } from '../../harness/napplet.ts';

const URL = 'wss://relay.hazeem.xyz';

test('with no url it offers the relays the monitors report', async ({ page }) => {
  const n = await open(page, 'relay');
  await expect(n.frame.getByTestId('picks').locator('button')).not.toHaveCount(0);
  expect(await n.frame.locator('#relays option').count()).toBeGreaterThan(100);
  expect((await n.sent('outbox.query')).length).toBeGreaterThan(0);
});

test('its open intent shows that relay: rtt per monitor, series, nips, software, host', async ({ page }) => {
  const n = await open(page, 'relay');
  await n.deliver('napplet:relay/open', { url: `${URL}/` });
  await expect(n.frame.getByTestId('vitals')).toBeVisible();
  await expect(n.frame.getByTestId('url')).toHaveValue(URL);
  await expect(n.frame.getByTestId('per-monitor').locator('.rtt-row')).toHaveCount(4);
  await expect(n.frame.getByTestId('open')).toContainText('ms');
  await expect(n.frame.getByTestId('nips')).toContainText('11');
  await expect(n.frame.getByTestId('facts')).toContainText('strfry');
  await expect(n.frame.getByTestId('facts')).toContainText('Cloudflare');
  await expect(n.frame.getByTestId('series').locator('polyline')).toHaveCount(1);
  await expect(n.frame.getByTestId('map')).toBeVisible();
  // the sink: it never invokes another napplet
  expect(await n.sent('intent.invoke')).toHaveLength(0);
});

test('picking from the list shows the relay and storage remembers it across reload', async ({ page }) => {
  const n = await open(page, 'relay');
  const first = n.frame.getByTestId('picks').locator('button').first();
  const url = await first.getAttribute('title');
  await first.click();
  await expect(n.frame.getByTestId('vitals')).toBeVisible();
  await page.waitForTimeout(600); // prefs write is debounced
  const again = await open(page, 'relay');
  await expect(again.frame.getByTestId('url')).toHaveValue(url!);
  await expect(again.frame.getByTestId('vitals')).toBeVisible();
});

test('typing a url works without intent or storage', async ({ page }) => {
  const n = await open(page, 'relay', { domains: ['outbox'] });
  const input = n.frame.getByTestId('url');
  await input.fill('relay.hazeem.xyz');
  await input.press('Enter');
  await input.blur();
  await expect(n.frame.getByTestId('vitals')).toBeVisible();
  await expect(input).toHaveValue(URL);
});

test('an unknown relay says so in one line', async ({ page }) => {
  const n = await open(page, 'relay');
  await n.deliver('napplet:relay/open', { url: 'wss://nobody.example' });
  await expect(n.frame.getByTestId('status')).toContainText('No monitor reports nobody.example');
});

test('a shell without outbox refuses it (outbox is required)', async ({ page }) => {
  await expect(open(page, 'relay', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});

// The vitals view at each frame (the frames spec shows the picker, since no url is delivered there).
for (const [frame, size] of Object.entries(SIZES)) {
  for (const scheme of ['dark', 'light'] as const) {
    test(`vitals at ${frame}, ${scheme}`, async ({ page }) => {
      const n = await open(page, 'relay', { size, scheme });
      await n.deliver('napplet:relay/open', { url: URL });
      await expect(n.frame.getByTestId('vitals')).toBeVisible();
      await page.waitForTimeout(300);
      const width = await n.frame.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(width).toBeLessThanOrEqual(1);
      const dir = join(import.meta.dirname, '..', 'screenshots');
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: join(dir, `vitals-${frame}-${scheme}.png`) });
    });
  }
}
