// monitor: picker without a pubkey, the profile from fixtures, its open
// intent, links out through intent, the remembered monitor, and no intent.

import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { open, SIZES } from '../../harness/napplet.ts';

const PUBLISHER = '9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019';

async function pubkeys(n: Awaited<ReturnType<typeof open>>): Promise<string[]> {
  return n.frame.locator('[data-testid=picker] button').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.pubkey!));
}

async function pickWithReports(n: Awaited<ReturnType<typeof open>>, page: Page): Promise<string> {
  // The first monitor in the picker whose profile has relays.
  for (const key of await pubkeys(n)) {
    await n.frame.locator(`[data-pubkey="${key}"]`).click();
    await expect(n.frame.getByTestId('relays')).toBeVisible();
    if ((await n.frame.getByTestId('relays').locator('.v').textContent()) !== '0') return key;
    await n.frame.getByTestId('change').click();
    await page.waitForTimeout(10);
  }
  throw new Error('no monitor with reports in fixtures');
}

test('without a pubkey it lists monitors, and a pick shows the profile', async ({ page }) => {
  const n = await open(page, 'monitor');
  await expect(n.frame.locator('[data-testid=picker] button')).not.toHaveCount(0);
  // only the active monitors: 11 of the fixtures' 46 published within twice their frequency
  expect((await pubkeys(n)).length).toBe(11);
  await expect(n.frame.getByTestId('picker-count')).toHaveText('11 active monitors');
  await pickWithReports(n, page);
  await expect(n.frame.getByTestId('cadence')).toContainText(/\d/);
  await expect(n.frame.getByTestId('rtt').locator('rect').first()).toBeAttached();
  await expect(n.frame.getByTestId('reports').locator('[data-link=relay]').first()).toBeVisible();
  await expect(n.frame.getByTestId('details')).toContainText('checks');
});

test('its open intent shows the monitor named by pubkey', async ({ page }) => {
  const n = await open(page, 'monitor');
  const keys = await pubkeys(n);
  await n.deliver('napplet:monitor/open', { pubkey: keys[1] });
  await expect(n.frame.getByTestId('profile')).toBeVisible();
  await expect(n.frame.getByTestId('pubkey')).toHaveAttribute('title', keys[1]);
});

test('links send intent.invoke to the nostr.watch napplets', async ({ page }) => {
  const n = await open(page, 'monitor');
  const key = await pickWithReports(n, page);
  await n.frame.locator('.tb [data-link=relay-list]').click();
  await n.frame.getByTestId('reports').locator('[data-link=relay]').first().click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(2);
  const sent = JSON.stringify(await n.sent('intent.invoke'));
  expect(sent).toContain(`35129:${PUBLISHER}:relay-list`);
  expect(sent).toContain(`35129:${PUBLISHER}:relay`);
  expect(sent).toContain(key);
});

test('globe links appear only for a monitor with geo', async ({ page }) => {
  const n = await open(page, 'monitor');
  const key = await pickWithReports(n, page);
  const geo = await n.frame.getByTestId('details').locator('dd').first().locator('.muted').textContent();
  await expect(n.frame.locator('.tb [data-link=monitor-globe]')).toHaveCount(geo ? 1 : 0);
  expect(key).toMatch(/^[0-9a-f]{64}$/);
});

test('it remembers the monitor across reload (storage)', async ({ page }) => {
  let n = await open(page, 'monitor');
  const key = await pickWithReports(n, page);
  await page.waitForTimeout(500);
  n = await open(page, 'monitor');
  await expect(n.frame.getByTestId('profile')).toBeVisible();
  await expect(n.frame.getByTestId('pubkey')).toHaveAttribute('title', key);
});

test('without intent, links render as plain text', async ({ page }) => {
  const n = await open(page, 'monitor', { domains: ['outbox'] });
  await pickWithReports(n, page);
  await expect(n.frame.locator('[data-link]')).toHaveCount(0);
  await expect(n.frame.locator('span.lnk').first()).toBeVisible();
});

test('a shell without outbox refuses it', async ({ page }) => {
  await expect(open(page, 'monitor', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});

// The profile at every frame size and scheme, opened by intent for a monitor
// with geo (Seoul, as in the mockup): <frame>-<scheme>-profile.png.
for (const [frame, size] of Object.entries(SIZES)) {
  for (const scheme of ['dark', 'light'] as const) {
    test(`profile frame ${frame} ${scheme}`, async ({ page }) => {
      const n = await open(page, 'monitor', { size, scheme });
      const key = (await pubkeys(n)).find((k) => k.startsWith('9bac3d58'))!;
      await n.deliver('napplet:monitor/open', { pubkey: key });
      await expect(n.frame.getByTestId('profile')).toBeVisible();
      await expect(n.frame.getByTestId('status')).toBeHidden();
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(import.meta.dirname, '..', 'screenshots', `${frame}-${scheme}-profile.png`) });
    });
  }
}

test('the header shows the monitor\'s name and photo from its profile', async ({ page }) => {
  const n = await open(page, 'monitor', { size: SIZES.regular });
  const keys = await pubkeys(n);
  const key = keys.find((k) => k.startsWith('3e3cf4f9'))!;
  await n.frame.locator(`[data-pubkey="${key}"]`).click();
  await expect(n.frame.getByTestId('header').locator('.who-name')).toHaveText('gittr relaymon');
  await expect(n.frame.getByTestId('pubkey').locator('.who-name')).toHaveText('gittr relaymon');
});

test('an inactive monitor with a photo still opens by intent, photo and all', async ({ page }) => {
  const n = await open(page, 'monitor', { size: SIZES.regular });
  const argus = '8bdd1aff';
  await n.frame.getByTestId('picker').waitFor();
  expect((await pubkeys(n)).some((k) => k.startsWith(argus))).toBe(false);
  const full = await page.evaluate((prefix) => window.harness!.env.store.events().find((e) => e.kind === 0 && e.pubkey.startsWith(prefix))?.pubkey, argus);
  await n.deliver('napplet:monitor/open', { pubkey: full! });
  await expect(n.frame.getByTestId('header').locator('.who-name')).toHaveText('Argus');
  await expect(n.frame.getByTestId('header').locator('img.who-photo')).toHaveAttribute('src', /^blob:/);
  await page.screenshot({ path: join(import.meta.dirname, '..', 'screenshots', 'regular-dark-header.png') });
});
