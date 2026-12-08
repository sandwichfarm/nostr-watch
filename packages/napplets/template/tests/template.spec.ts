// The template proves the harness: it opens in the test shell, reads the
// NIP-66 fixtures through outbox, and a shell without outbox refuses it.

import { expect, test } from '@playwright/test';
import { open } from '../../harness/napplet.ts';

test('it counts the relays the monitors report', async ({ page }) => {
  const n = await open(page, 'template');
  await expect(n.frame.getByTestId('relays')).toContainText(/\d{2,}/);
  const queries = await n.sent('outbox.query');
  expect(queries.length).toBeGreaterThan(0);
});

test('a shell without outbox refuses it (outbox is required)', async ({ page }) => {
  await expect(open(page, 'template', { domains: ['theme'] })).rejects.toThrow(/outbox/);
});
