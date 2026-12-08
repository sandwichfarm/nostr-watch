// Monitor identity in monitor-list: names and photos from the fixtures'
// kind 0 (NAP-RELAY, one subscription per indexer relay with options.relay,
// photos through NAP-RESOURCE as blob: images), the indexer setting
// (remembered, sent as options.relay), names falling back without relay,
// and the inactive toggle.

import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { open } from '../../harness/napplet.ts';

const ARGUS = '8bdd1aff';
const LIZARD = 'b2c949c0';
const rows = (n: Awaited<ReturnType<typeof open>>) => n.frame.locator('tbody tr:not(.spacer)');

/** The `relay` of every relay.subscribe for kind 0. */
async function profileRelays(n: Awaited<ReturnType<typeof open>>): Promise<string[]> {
  const sent = await n.sent('relay.subscribe');
  return sent.filter((m) => JSON.stringify(m.filters ?? m.filter ?? '').includes('"kinds":[0]')).map((m) => String(m.relay ?? (m.options as { relay?: string } | undefined)?.relay ?? ''));
}

test('names and photos arrive from the indexers', async ({ page }) => {
  const n = await open(page, 'monitor-list');
  await n.frame.getByTestId('inactive').click();
  await expect(n.frame.locator(`[data-who^="${ARGUS}"] .who-name`)).toHaveText('Argus');
  await expect(n.frame.locator(`[data-who^="${LIZARD}"] .who-name`)).toHaveText('monitorlizard');
  await expect.poll(() => n.frame.locator('.who[data-named="true"]').count()).toBe(29);
  // photos: blob: URLs that decode under the napplet's CSP
  const photo = n.frame.locator(`[data-who^="${ARGUS}"] img.who-photo`);
  await expect(photo).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => photo.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  // monitors without a profile keep the short npub and an identicon
  await expect(n.frame.locator('.who[data-named="false"] .who-icon').first()).toBeVisible();
  await expect(n.frame.locator('.who[data-named="false"] .who-name').first()).toHaveText(/^npub1.{6}…/);
  expect([...new Set(await profileRelays(n))].sort()).toEqual(['wss://purplepag.es', 'wss://relay.damus.io', 'wss://relay.primal.net']);
  await page.screenshot({ path: join(import.meta.dirname, '..', 'screenshots', 'profiles-regular-dark.png') });
});

test('without relay, names fall back to the short npub', async ({ page }) => {
  const n = await open(page, 'monitor-list', { domains: ['outbox', 'storage', 'intent', 'resource'] });
  await expect(rows(n).first()).toBeVisible();
  await expect(n.frame.locator('.who').first()).toBeVisible();
  expect(await n.frame.locator('.who[data-named="true"]').count()).toBe(0);
  expect(await profileRelays(n)).toEqual([]);
});

test('without relay, NAP-COMMON resolves the names', async ({ page }) => {
  const n = await open(page, 'monitor-list', { domains: ['outbox', 'storage', 'intent', 'resource', 'common'] });
  await n.frame.getByTestId('inactive').click();
  await expect(n.frame.locator(`[data-who^="${ARGUS}"] .who-name`)).toHaveText('Argus');
  await expect.poll(() => n.frame.locator('.who[data-named="true"]').count()).toBe(29);
  expect(await profileRelays(n)).toEqual([]);
  expect((await n.sent('common.getProfile')).length).toBeGreaterThan(0);
});

test('when the indexers find nothing, NAP-COMMON fills in', async ({ page }) => {
  const n = await open(page, 'monitor-list');
  await n.frame.getByTestId('indexers-button').click();
  const editor = n.frame.getByTestId('indexer-editor');
  // an indexer that holds none of these profiles
  await editor.getByTestId('indexer-input').fill('wss://empty.example');
  await editor.getByTestId('indexer-add').click();
  for (const url of ['wss://purplepag.es', 'wss://relay.primal.net', 'wss://relay.damus.io']) await editor.locator(`[data-indexer="${url}"] button`).click();
  await expect(editor.locator('[data-indexer]')).toHaveCount(1);
  await page.waitForTimeout(400);
  const m = await open(page, 'monitor-list');
  await m.frame.getByTestId('inactive').click();
  await expect.poll(async () => [...new Set(await profileRelays(m))]).toEqual(['wss://empty.example']);
  await expect.poll(() => m.frame.locator('.who[data-named="true"]').count(), { timeout: 15_000 }).toBe(29);
  expect((await m.sent('common.getProfile')).length).toBeGreaterThan(0);
});

test('the indexer setting is remembered and sent as options.relay', async ({ page }) => {
  let n = await open(page, 'monitor-list');
  await n.frame.getByTestId('indexers-button').click();
  const editor = n.frame.getByTestId('indexer-editor');
  await expect(editor.locator('[data-indexer]')).toHaveCount(3);
  await editor.getByTestId('indexer-input').fill('https://not.a.relay');
  await editor.getByTestId('indexer-add').click();
  await expect(editor.locator('.ix-err')).toHaveText(/wss/);
  await editor.getByTestId('indexer-input').fill('wss://Indexer.Example/');
  await editor.getByTestId('indexer-add').click();
  await editor.locator('[data-indexer="wss://relay.damus.io"] button').click();
  await expect(editor.locator('[data-indexer]')).toHaveCount(3);
  await expect.poll(() => profileRelays(n)).toContain('wss://indexer.example');
  await page.waitForTimeout(400);

  n = await open(page, 'monitor-list');
  await expect.poll(async () => [...new Set(await profileRelays(n))].sort()).toEqual(['wss://indexer.example', 'wss://purplepag.es', 'wss://relay.primal.net']);
  await n.frame.getByTestId('indexers-button').click();
  await expect(n.frame.locator('[data-indexer]')).toHaveCount(3);
  await n.frame.getByTestId('indexer-reset').click();
  await expect(n.frame.locator('[data-indexer="wss://relay.damus.io"]')).toHaveCount(1);
});

test('inactive monitors hide behind a remembered toggle', async ({ page }) => {
  let n = await open(page, 'monitor-list');
  await expect(n.frame.getByTestId('count')).toHaveText('11 monitors');
  expect(await n.frame.locator('tr.inactive').count()).toBe(0);
  await n.frame.getByTestId('inactive').click();
  await expect(n.frame.getByTestId('inactive')).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.getByTestId('count')).toHaveText('46 monitors');
  await expect(n.frame.locator('tr.inactive').first()).toBeVisible();
  await page.waitForTimeout(500);
  n = await open(page, 'monitor-list');
  await expect(n.frame.getByTestId('inactive')).toHaveAttribute('aria-pressed', 'true');
  await expect(n.frame.getByTestId('count')).toHaveText('46 monitors');
});

for (const name of ['monitor-list', 'monitor-globe']) {
  test(`${name}: the shell's settings (NAP-CONFIG) accept the indexers key and a change re-queries`, async ({ page }) => {
    const n = await open(page, name);
    const windowId = await page.evaluate(async () => {
      const config = window.harness!.env.get('config') as unknown as { mock: { state(): { schemas: Map<string, { schema: { properties: Record<string, unknown> } }> } } };
      for (let i = 0; i < 50 && config.mock.state().schemas.size === 0; i++) await new Promise((r) => setTimeout(r, 50));
      const [[id, entry]] = [...config.mock.state().schemas];
      if (!('indexers' in entry.schema.properties)) throw new Error('no indexers in the accepted schema');
      return id;
    });
    await page.evaluate((id) => {
      const config = window.harness!.env.get('config') as unknown as { commit(id: string, values: Record<string, unknown>): unknown };
      config.commit(id, { indexers: ['wss://shell.example'] });
    }, windowId);
    await expect.poll(() => profileRelays(n)).toContain('wss://shell.example');
  });
}
