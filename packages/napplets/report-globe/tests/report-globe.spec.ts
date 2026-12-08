// Report globe in the test shell: the globe renders, the selection persists,
// an incoming monitor list is applied or asked about, the feed links to relay.

import { expect, test, type Page } from '@playwright/test';
import { open, type Opened } from '../../harness/napplet.ts';

const HINT = '35129:9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019:relay';

async function geoMonitors(n: Opened): Promise<string[]> {
  return n.frame.locator('[data-monitor]').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.monitor!));
}

async function reopen(page: Page): Promise<Opened> {
  return open(page, 'report-globe');
}

test('a globe canvas renders, seeded with monitors, relays and recent reports', async ({ page }) => {
  const n = await open(page, 'report-globe');
  const canvas = n.frame.getByTestId('globe');
  await expect(canvas).toBeVisible();
  expect(['webgl', '2d']).toContain(await canvas.getAttribute('data-renderer'));
  const box = await canvas.boundingBox();
  expect(box!.width).toBeGreaterThan(200);
  await expect(n.frame.getByTestId('monitor-count')).toHaveText('9');
  await expect(n.frame.locator('[data-monitor]')).toHaveCount(9); // the 9 active of the fixtures' 20 geo monitors
  await expect(n.frame.locator('[data-testid="feed"] [data-relay]').first()).toBeVisible();
  const queries = await n.sent('outbox.query');
  expect(queries.length).toBeGreaterThan(0);
});

test('the selection, controls and pause survive a reload', async ({ page }) => {
  let n = await open(page, 'report-globe');
  const [first] = await geoMonitors(n);
  await n.frame.locator(`[data-monitor="${first}"]`).uncheck();
  await expect(n.frame.getByTestId('monitor-count')).toHaveText('8');
  await n.frame.locator('[data-param="cooldown"]').evaluate((el: HTMLInputElement) => {
    el.value = '45';
    el.dispatchEvent(new Event('input'));
  });
  await n.frame.getByTestId('pause').click();
  await page.waitForTimeout(800);
  n = await reopen(page);
  await expect(n.frame.getByTestId('monitor-count')).toHaveText('8');
  await expect(n.frame.locator(`[data-monitor="${first}"]`)).not.toBeChecked();
  await expect(n.frame.locator('[data-param="cooldown"]')).toHaveValue('45');
  await expect(n.frame.getByTestId('pause')).toHaveAttribute('aria-pressed', 'true');
});

test('with no local selection an incoming list is applied without asking', async ({ page }) => {
  const n = await open(page, 'report-globe');
  const geo = await geoMonitors(n);
  await n.deliver('napplet:report-globe/open', { monitors: `${geo[2]},${geo[3]}` });
  await expect(n.frame.getByTestId('monitor-count')).toHaveText('2');
  await expect(n.frame.getByTestId('prompt')).toHaveCount(0);
  await expect(n.frame.locator(`[data-monitor="${geo[2]}"]`)).toBeChecked();
  await expect(n.frame.locator(`[data-monitor="${geo[0]}"]`)).not.toBeChecked();
});

test.describe('with a local selection an incoming list prompts', () => {
  async function picked(page: Page) {
    const n = await open(page, 'report-globe');
    const geo = await geoMonitors(n);
    await n.frame.getByRole('button', { name: 'none' }).click();
    for (const m of geo.slice(0, 3)) await n.frame.locator(`[data-monitor="${m}"]`).check();
    await expect(n.frame.getByTestId('monitor-count')).toHaveText('3');
    await n.deliver('napplet:report-globe/open', { monitors: `${geo[2]},${geo[5]},${geo[6]}` });
    const prompt = n.frame.getByTestId('prompt');
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText('sent 3 monitors');
    await expect(prompt).toContainText('You already picked 3 monitors here.');
    await expect(prompt.locator('[data-choice="add"]')).toHaveText('Add to current selection (5)');
    return { n, geo, prompt };
  }

  test('Enable these monitors replaces the selection', async ({ page }) => {
    const { n, geo, prompt } = await picked(page);
    await prompt.getByRole('button', { name: 'Enable these monitors' }).click();
    await expect(prompt).toHaveCount(0);
    await expect(n.frame.getByTestId('monitor-count')).toHaveText('3');
    await expect(n.frame.locator(`[data-monitor="${geo[0]}"]`)).not.toBeChecked();
    await expect(n.frame.locator(`[data-monitor="${geo[5]}"]`)).toBeChecked();
  });

  test('Add to current selection merges', async ({ page }) => {
    const { n, geo, prompt } = await picked(page);
    await prompt.getByRole('button', { name: /Add to current selection/ }).click();
    await expect(prompt).toHaveCount(0);
    await expect(n.frame.getByTestId('monitor-count')).toHaveText('5');
    await expect(n.frame.locator(`[data-monitor="${geo[0]}"]`)).toBeChecked();
    await expect(n.frame.locator(`[data-monitor="${geo[6]}"]`)).toBeChecked();
  });

  test('Ignore keeps the selection', async ({ page }) => {
    const { n, geo, prompt } = await picked(page);
    await prompt.getByRole('button', { name: 'Ignore' }).click();
    await expect(prompt).toHaveCount(0);
    await expect(n.frame.getByTestId('monitor-count')).toHaveText('3');
    await expect(n.frame.locator(`[data-monitor="${geo[5]}"]`)).not.toBeChecked();
  });
});

test('the controls panel collapses and the choice is remembered', async ({ page }) => {
  let n = await open(page, 'report-globe', { size: [900, 600] });
  const panel = n.frame.getByTestId('panel');
  await expect(panel).toBeVisible();
  await n.frame.getByTestId('controls').click();
  await expect(panel).toBeHidden();
  await page.waitForTimeout(500);
  n = await open(page, 'report-globe', { size: [900, 600] });
  await expect(n.frame.getByTestId('panel')).toBeHidden();
});

test('a report in the feed opens relay', async ({ page }) => {
  const n = await open(page, 'report-globe');
  const row = n.frame.locator('[data-testid="feed"] [data-relay]').first();
  const url = await row.getAttribute('data-relay');
  await row.locator('button[data-link="relay"]').click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBeGreaterThan(0);
  const [sent] = await n.sent('intent.invoke');
  const text = JSON.stringify(sent);
  expect(text).toContain(HINT);
  expect(text).toContain('"convention":"napplet:relay/open"');
  expect(sent.request).toMatchObject({ payload: { url } });
});

test('a shell without storage or intent refuses it (both required)', async ({ page }) => {
  await expect(open(page, 'report-globe', { domains: ['outbox', 'theme'] })).rejects.toThrow(/storage|intent/);
});

test('a live report flashes and tops the feed', async ({ page }) => {
  const n = await open(page, 'report-globe');
  await expect(n.frame.locator('[data-testid="feed"] [data-relay]').first()).toBeVisible();
  const geo = await geoMonitors(n);
  const url = 'wss://live.example.com';
  await page.evaluate(
    ({ monitor, url }) => {
      window.harness!.env.store.add({
        id: 'f'.repeat(64),
        pubkey: monitor,
        created_at: Math.floor(Date.now() / 1000) + 1,
        kind: 30166,
        tags: [['d', url], ['n', 'clearnet'], ['rtt-open', '123'], ['g', 'u33dc0']],
        content: '',
        sig: '0'.repeat(128),
      });
    },
    { monitor: geo[0], url },
  );
  await expect(n.frame.locator('[data-testid="feed"] [data-relay]').first()).toHaveAttribute('data-relay', url);
  await expect(n.frame.getByTestId('rate')).toHaveText('1 report/min');
});

test('a list sent while it is still booting is applied once monitors load', async ({ page }) => {
  const first = await open(page, 'report-globe');
  const geo = await geoMonitors(first);
  await page.goto('/shell.html?napplet=report-globe');
  await page.waitForFunction(() => window.harness !== undefined);
  const delivery = { sender: 'harness', archetype: 'report-globe', action: 'open', convention: 'napplet:report-globe/open', payload: { monitors: `${geo[4]},${geo[5]}` } };
  await page.waitForFunction((d) => window.harness!.post({ type: 'intent.deliver', delivery: d }), delivery);
  const frame = page.frameLocator('iframe[data-testid="napplet"]');
  await frame.locator('html[data-ready="true"]').waitFor({ state: 'attached' });
  await expect(frame.getByTestId('monitor-count')).toHaveText('2');
  await expect(frame.getByTestId('prompt')).toHaveCount(0);
});
