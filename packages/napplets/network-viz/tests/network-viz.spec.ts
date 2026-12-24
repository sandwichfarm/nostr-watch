import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

const source = 'wss://relay.nostr.watch';
const monitor = '9ba6484003e8e88600f97ebffd897b2fe82753082e8e0cd8ea19aac0ff2b712b';

test('single-file build with no direct network, signer or browser storage access', async () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  expect(html).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB)\b|window\.nostr|document\.cookie/);
  expect(html).not.toMatch(/<(?:script|img|iframe|link)\b[^>]*\b(?:src|href)=(?!["']data:)|url\(["']?https?:/i);
});

test('relay alone supports the five scenes, playback, zoom, projections and trace modes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const n = await open(page, 'network-viz', { domains: ['relay'], size: [900, 600] });
  const scene = (name: string) => n.frame.getByRole('button', { name, exact: true });
  await scene('Overview').click();
  await expect(n.frame.locator('.stats')).toContainText('500');
  const sent = await n.sent('relay.subscribe');
  expect(sent.map(m => m.relay)).toEqual([source, source, source]);
  expect(sent.map(m => (m.filters as { kinds: number[] }[])[0].kinds[0])).toEqual([10166, 30166, 1066]);
  await scene('Operator Spotlight').click();
  await expect(n.frame.locator('.person')).toBeVisible();
  await scene('Monitor Sweep').click();
  await expect(n.frame.locator('.person .who-icon')).toBeVisible();
  await expect(n.frame.locator('#stage')).toHaveAttribute('data-projection', 'map');
  await n.frame.locator('.row').nth(1).click();
  await expect(n.frame.locator('.row').nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(n.frame.locator('#focus time')).toHaveCount(1);
  await scene('Show globe').click();
  await scene('Zoom in').click();
  await expect(n.frame.locator('#ratio')).toHaveText('1.6×');
  await scene('Use fibre traces').click();
  await expect(n.frame.locator('#stage')).toHaveAttribute('data-traces', 'fibre');
  for (const name of ['New Relays', 'Relay Updates', 'New Versions']) {
    await scene(name).click();
    await expect(n.frame.locator('.waiting')).toBeVisible();
    await expect(n.frame.locator('#ratio')).toHaveText('1.6×');
  }
  expect((await n.sent()).every(m => /^(relay|shell)\./.test(m.type))).toBe(true);
  expect(errors).toEqual([]);
});

test('live events arrive after an empty catch-up and changes stay distinct from launches', async ({ page }) => {
  const n = await open(page, 'network-viz', { empty: true, domains: ['relay'] });
  const scene = (kind: string) => n.frame.locator('[data-kind="' + kind + '"]');
  await expect(n.frame.locator('.waiting')).toContainText('Waiting for monitor reports');
  await scene('overview').click();
  await page.evaluate(() => {
    const store = window.harness!.env.store;
    const at = Math.floor(Date.now() / 1000);
    const pubkey = 'a'.repeat(64);
    store.publish({
      kind: 30166, created_at: at, tags: [['d', 'wss://sample.test'], ['rtt-open', '601'], ['g', 'u33db']],
      content: JSON.stringify({ software: 'https://github.com/hoytech/strfry' }),
    }, pubkey);
    store.publish({ kind: 1066, created_at: at, tags: [['r', 'ws://satellite.onion'], ['O', 'init']], content: '' }, pubkey);
    store.publish({ kind: 1066, created_at: at + 2, tags: [['r', 'wss://sample.test'], ['C', 'version', '0.1', '0.2']], content: '' }, pubkey);
  });
  for (const kind of ['checks', 'sweep', 'init', 'update', 'version'])
    await expect(scene(kind).locator('small')).toHaveText('1');
  await scene('init').click();
  await expect(n.frame.locator('.row')).toContainText('satellite.onion');
  await expect(n.frame.locator('.row')).toContainText('Tor');
  await scene('update').click();
  await expect(n.frame.locator('#leaders del')).toHaveText('0.1');
  await expect(n.frame.locator('#leaders strong')).toHaveText('0.2');
  await scene('version').click();
  await expect(n.frame.locator('.person')).toHaveText('0.2');
  await expect(scene('update')).toHaveAttribute('data-pending', 'false');
  expect(await page.evaluate(() => window.harness!.signed)).toEqual([]);
});

test('shell profile, avatar, controls, configuration, theme and remembered zoom', async ({ page }) => {
  const n = await open(page, 'network-viz', { size: [320, 560], config: { monitors: [monitor], projection: 'globe' } });
  const f = n.frame;
  const stage = f.locator('#stage');
  await expect.poll(async () => (await n.sent('relay.subscribe')).at(-1)?.filters)
    .toEqual(expect.arrayContaining([expect.objectContaining({ authors: [monitor] })]));
  await expect(f.locator('[role=status]')).toHaveText('Live');
  await f.locator('[data-kind=overview]').click();
  await page.evaluate(() => window.harness!.post({ type: 'keys.action', actionId: 'network-viz.sweep' }));
  await expect(f.locator('.person')).toContainText('Chopped Cheese');
  await expect(f.locator('.person img')).toHaveAttribute('src', /^blob:/);
  for (const [width, height] of [[320, 560], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => f.locator('#focus').evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
  }
  expect((await n.sent('common.getProfile')).at(-1)?.target).toBe(monitor);
  expect((await n.sent('resource.bytes')).length).toBeGreaterThan(0);
  await n.configure({ projection: 'map', traces: 'fibre' });
  await expect(stage).toHaveAttribute('data-projection', 'map');
  await expect(stage).toHaveAttribute('data-traces', 'fibre');
  await f.getByRole('button', { name: 'Zoom in' }).click();
  await expect(f.locator('#ratio')).toHaveText('1.1×');
  await page.evaluate(() => window.harness!.setTheme({ background: '#ffffff', text: '#10241a', primary: '#108040' }));
  await expect(f.locator('html')).toHaveAttribute('data-scheme', 'light');
  await expect(f.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await f.getByRole('button', { name: 'Preferences' }).click();
  await expect(f.getByRole('dialog')).toBeVisible();
  await f.getByRole('button', { name: 'Close preferences' }).click();
  await expect.poll(async () => (await n.sent('storage.set')).map(m => m.key)).toContain('network-viz.zoom');
  await page.reload();
  await expect(stage).toHaveAttribute('data-projection', 'map');
  await expect(stage).toHaveAttribute('data-traces', 'fibre');
  await expect(f.locator('#ratio')).toHaveText('1.1×');
});

test('shell key reassignment, opt-in audio and frame teardown', async ({ page }) => {
  const n = await open(page, 'network-viz', { empty: true });
  const f = n.frame;
  await f.getByRole('button', { name: 'Enable sound' }).click();
  await expect(f.getByRole('button', { name: 'Mute sound' })).toBeVisible();
  await expect.poll(async () => (await n.sent('keys.registerAction')).length).toBe(16);
  await page.evaluate(() => window.harness!.post({
    type: 'keys.bindings', bindings: [{ key: 'h', actionId: 'network-viz.projection' }],
  }));
  await f.getByRole('button', { name: 'Preferences' }).focus();
  await page.keyboard.press('h');
  await expect(f.locator('#stage')).toHaveAttribute('data-projection', 'map');
  await f.locator('body').evaluate(body => {
    body.ownerDocument.defaultView!.dispatchEvent(new PageTransitionEvent('pagehide'));
  });
  await expect.poll(async () => (await n.sent('relay.close')).length).toBe(3);
  await expect.poll(async () => (await n.sent('keys.unregisterAction')).length).toBe(16);
  await expect.poll(async () => (await n.sent('config.unsubscribe')).length).toBe(1);
});
