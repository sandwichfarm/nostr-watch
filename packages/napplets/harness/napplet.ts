// What every napplet's tests use: open a built napplet in the test shell
// with the domains, theme and frame size a test asks for.
//
//   const n = await open(page, 'relay-list', { domains: ['outbox', 'theme'], size: [320, 560] });
//   await expect(n.frame.getByTestId('table')).toBeVisible();

import type { FrameLocator, Page } from '@playwright/test';

export interface OpenOptions {
  /** Domains the shell gives; default every domain the manifest declares. */
  domains?: string[];
  scheme?: 'dark' | 'light';
  size?: [number, number];
  /** Leave the mock relays empty. */
  empty?: boolean;
  /** How `intent.invoke` is answered: the Kehto mock (default), `accept` (ok: true), or `hold` until `harness.intent.release()`. */
  intent?: 'accept' | 'hold';
  /** The shell's NAP-CONFIG values for the napplet. */
  config?: Record<string, unknown>;
  /** Keep the fixtures' own (hours-old) times, as a snapshot shell serves them. */
  snapshot?: boolean;
}

export interface Opened {
  page: Page;
  frame: FrameLocator;
  /** NAP envelopes the napplet sent, in order. */
  sent(type?: string): Promise<{ type: string; [key: string]: unknown }[]>;
  /** Deliver an intent to the napplet, as the runtime would after accepting one. */
  deliver(convention: string, payload: Record<string, unknown>): Promise<void>;
  /** Change the napplet's settings in the shell while it runs (NAP-CONFIG); the rest go back to what it was opened with. */
  configure(values: Record<string, unknown>): Promise<void>;
}

export const SIZES: Record<string, [number, number]> = { tiny: [200, 160], compact: [320, 560], regular: [900, 600], wide: [1600, 1000] };

export async function open(page: Page, name: string, options: OpenOptions = {}): Promise<Opened> {
  if (options.size) await page.setViewportSize({ width: options.size[0], height: options.size[1] });
  const query = new URLSearchParams({ napplet: name });
  if (options.domains) query.set('domains', options.domains.join(','));
  if (options.scheme) query.set('scheme', options.scheme);
  if (options.empty) query.set('fixtures', 'none');
  if (options.intent) query.set('intent', options.intent);
  if (options.config) query.set('config', JSON.stringify(options.config));
  if (options.snapshot) query.set('snapshot', '');
  await page.emulateMedia({ colorScheme: options.scheme ?? 'dark' });
  await page.goto(`/shell.html?${query}`);
  await page.waitForFunction(() => window.harness !== undefined || window.harnessError !== undefined);
  const error = await page.evaluate(() => window.harnessError);
  if (error) throw new Error(error);
  const frame = page.frameLocator('iframe[data-testid="napplet"]');
  await frame.locator('html[data-ready="true"]').waitFor({ state: 'attached', timeout: 15_000 });
  return {
    page,
    frame,
    sent: (type) => page.evaluate((t) => window.harness!.sent.filter((m) => !t || m.type === t), type ?? null),
    deliver: (convention, payload) =>
      page.evaluate(
        ({ convention, payload }) => {
          // over the napplet's shell port: the runtime ignores envelopes posted to the window
          const [, archetype, action] = /^napplet:([^/]+)\/(.+)$/.exec(convention)!;
          if (!window.harness!.post({ type: 'intent.deliver', delivery: { sender: 'harness', archetype, action, convention, payload } })) throw new Error('No shell port to the napplet');
        },
        { convention, payload },
      ),
    configure: (values) =>
      page.evaluate((next) => {
        const config = window.harness!.env.get('config') as unknown as { mock: { state(): { schemas: Map<string, unknown> } }; commit(id: string, values: Record<string, unknown>): unknown };
        const [id] = [...config.mock.state().schemas.keys()];
        if (!id) throw new Error('The napplet registered no settings');
        config.commit(id, next);
      }, { ...options.config, ...values }),
  };
}

import type {} from './shell.ts';
