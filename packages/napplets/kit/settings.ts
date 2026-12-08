// Settings the shell can show and change (NAP-CONFIG, draft, napplet/naps PR
// #14 @ bed9cb5). The napplet registers a JSON Schema; the shell renders the
// settings UI, persists the values and pushes them. The same values have
// in-napplet controls: a push from the shell moves those controls too.

import { has } from './domains.ts';

type ConfigApi = {
  registerSchema(schema: Record<string, unknown>, version?: number): Promise<void>;
  subscribe(callback: (values: Record<string, unknown>) => void): { close(): void };
  openSettings(options?: { section?: string }): void;
};

function api(): ConfigApi | null {
  return has('config') ? ((globalThis as unknown as { napplet: { config: ConfigApi } }).napplet.config) : null;
}

/** Register `schema` and hear every value push. Returns a closer; a no-op without `config`. */
export async function followConfig(schema: Record<string, unknown>, onValues: (values: Record<string, unknown>) => void): Promise<() => void> {
  const config = api();
  if (!config) return () => {};
  try {
    await config.registerSchema(schema);
  } catch {
    return () => {};
  }
  const subscription = config.subscribe(onValues);
  return () => subscription.close();
}

/** Ask the shell to show this napplet's settings, if it can. */
export function openShellSettings(): boolean {
  const config = api();
  if (!config) return false;
  config.openSettings();
  return true;
}
