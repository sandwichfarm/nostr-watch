// Link feedback (kit/links.ts) in a real napplet (relay-list): two quick
// clicks send one intent.invoke; the link shows "opening…" and the beam runs
// while the shell holds the answer, then "sent ✓"; a refused link shows the
// shell's error and clears. A row opened by double-click (no badge) flashes.
// Screenshots: harness/screenshots/feedback-<state>[-compact].png.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { open, SIZES } from '../napplet.ts';

const SHOTS = join(import.meta.dirname, '..', 'screenshots');

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

for (const [suffix, size] of [['', SIZES.regular], ['-compact', SIZES.compact]] as const) {
  test(`two quick clicks send one invoke: opening…, then sent ✓${suffix ? ' (compact)' : ''}`, async ({ page }) => {
    const n = await open(page, 'relay-list', { intent: 'hold', size });
    const row = n.frame.locator('tbody tr[data-key]').first();
    const link = row.locator('button[data-link="relay"]');
    await link.click();
    await link.click();
    await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(1);
    await expect(link).toHaveClass(/\bpending\b/);
    await expect(row.locator('.lnk-badge')).toHaveText('opening…');
    await expect(n.frame.getByTestId('intent-beam')).toBeVisible();
    await page.waitForTimeout(200);
    expect(await n.sent('intent.invoke')).toHaveLength(1);
    await shot(page, `feedback-pending${suffix}`);

    await page.evaluate(() => window.harness!.intent.release('accept'));
    await expect(row.locator('.lnk-badge')).toHaveText('sent ✓');
    await expect(link).toHaveClass(/\bsent\b/);
    await expect(n.frame.getByTestId('intent-beam')).toBeHidden();
    await shot(page, `feedback-sent${suffix}`);
    // held: a click now sends nothing
    await link.click();
    await page.waitForTimeout(200);
    expect(await n.sent('intent.invoke')).toHaveLength(1);
  });
}

test('a refused link shows the shell error, then clears and can be sent again', async ({ page }) => {
  const n = await open(page, 'relay-list', { size: SIZES.regular });
  const row = n.frame.locator('tbody tr[data-key]').first();
  const link = row.locator('button[data-link="relay"]');
  await link.click();
  // the Kehto mock knows no nostr.watch archetype
  await expect(row.locator('.lnk-badge.failed')).toHaveText('no handler');
  await expect(link).toHaveClass(/\bfailed\b/);
  await shot(page, 'feedback-failed');
  await expect(row.locator('.lnk-badge')).toHaveCount(0, { timeout: 6000 });
  await link.click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(2);
});

test('a failed link sends again on the next click', async ({ page }) => {
  const n = await open(page, 'relay-list');
  const link = n.frame.locator('tbody tr[data-key]').first().locator('button[data-link="relay"]');
  await link.click();
  await expect(n.frame.locator('.lnk-badge.failed')).toHaveCount(1);
  await link.click();
  await expect.poll(async () => (await n.sent('intent.invoke')).length).toBe(2);
});

test('a row opened by double-click flashes and runs the beam', async ({ page }) => {
  const n = await open(page, 'relay-list', { intent: 'hold' });
  const row = n.frame.locator('tbody tr[data-key]').nth(1);
  await row.dblclick();
  await expect(row).toHaveClass(/\blink-flash\b/);
  await expect(n.frame.getByTestId('intent-beam')).toBeVisible();
  // its own link shows the request too
  await expect(row.locator('.lnk-badge')).toHaveText('opening…');
  await row.dblclick();
  await page.waitForTimeout(200);
  expect(await n.sent('intent.invoke')).toHaveLength(1);
});
