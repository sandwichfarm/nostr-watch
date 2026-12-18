// Settings the shell can show and change (NAP-CONFIG, draft, napplet/naps PR
// #14 @ bed9cb5). The napplet registers a JSON Schema; the shell renders the
// settings UI, persists the values and pushes them. The same values have
// in-napplet controls: a push from the shell moves those controls too.
//
// The first push is how the shell starts the napplet: a default for whatever the
// user has not set here themselves. A value that changes in a later push is the
// user setting it in the shell, and counts like one set in the napplet.

import { has } from './domains.ts';

type ConfigApi = {
  registerSchema(schema: Record<string, unknown>, version?: number): Promise<void>;
  subscribe(callback: (values: Record<string, unknown>) => void): { close(): void };
  openSettings(options?: { section?: string }): void;
};

function api(): ConfigApi | null {
  return has('config') ? ((globalThis as unknown as { napplet: { config: ConfigApi } }).napplet.config) : null;
}

export interface Push {
  /** The first push: what the napplet starts with. */
  initial: boolean;
  /** Every value on the first push, only the ones that changed after it. */
  values: Record<string, unknown>;
}

/** Tells the first push from later ones, and what a later one changed (a push carries every key). */
export function pushReader(): (values: Record<string, unknown>) => Push {
  let last: Record<string, unknown> | null = null;
  return (values) => {
    const before = last;
    last = { ...values };
    if (!before) return { initial: true, values: last };
    return { initial: false, values: Object.fromEntries(Object.entries(last).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key]))) };
  };
}

/**
 * Register `schema` and hear every push. Resolves once the first push is in, so
 * the napplet can start from it, or after `timeoutMs` (a late first push is still
 * `initial`). Returns a closer; a no-op without `config`.
 */
export async function followConfig(schema: Record<string, unknown>, onPush: (push: Push) => void, timeoutMs = 1000): Promise<() => void> {
  const config = api();
  if (!config) return () => {};
  let closed = false;
  let subscription: { close(): void } | undefined;
  const first = (async () => {
    await config.registerSchema(schema);
    if (closed) return;
    const read = pushReader();
    await new Promise<void>((resolve) => {
      subscription = config.subscribe((values) => {
        onPush(read(values));
        resolve();
      });
    });
  })().catch(() => {});
  await Promise.race([first, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
  return () => {
    closed = true;
    subscription?.close();
  };
}

/** Ask the shell to show this napplet's settings, if it can. */
export function openShellSettings(): boolean {
  const config = api();
  if (!config) return false;
  config.openSettings();
  return true;
}
