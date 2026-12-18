// What a napplet remembers between runs (NAP-STORAGE, draft, napplet/naps PR #3
// @ 4f4cf0c): sort order, filters, a globe's selected monitors and controls.
// Without `storage` it remembers for this run only, and says nothing: nothing
// is lost that the user didn't just set.

import { storageGetItem, storageSetItem } from '@napplet/sdk';
import { has } from './domains.ts';

const memory = new Map<string, string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** The stored object as it is, or null when nothing (or nothing readable) is stored: what was never saved is absent. */
export async function loadStored(key: string): Promise<Record<string, unknown> | null> {
  let raw: string | null = memory.get(key) ?? null;
  if (has('storage')) {
    try {
      raw = await storageGetItem(key);
    } catch {
      raw = null;
    }
  }
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The stored value merged over `defaults` (unknown keys dropped, wrong types replaced by the default). */
export async function loadPrefs<T extends Record<string, unknown>>(key: string, defaults: T): Promise<T> {
  return mergePrefs(defaults, await loadStored(key));
}

export function mergePrefs<T extends Record<string, unknown>>(defaults: T, stored: unknown): T {
  const out = { ...defaults };
  if (!stored || typeof stored !== 'object') return out;
  for (const k of Object.keys(defaults) as (keyof T)[]) {
    const value = (stored as Record<string, unknown>)[k as string];
    const fallback = defaults[k];
    if (value === undefined) continue;
    if (Array.isArray(fallback) ? Array.isArray(value) : typeof value === typeof fallback && value !== null) out[k] = value as T[keyof T];
  }
  return out;
}

/** Save `value` under `key`, coalescing bursts (a slider drag) into one write. */
export function savePrefs(key: string, value: unknown, delay = 300): void {
  const text = JSON.stringify(value);
  memory.set(key, text);
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(write, delay, key));
}

function write(key: string): void {
  clearTimeout(timers.get(key));
  timers.delete(key);
  if (has('storage')) storageSetItem(key, memory.get(key)!).catch(() => {});
}

// a frame closed within a burst's delay still saves it
if (typeof document !== 'undefined') {
  const flush = () => [...timers.keys()].forEach(write);
  document.addEventListener('visibilitychange', () => document.hidden && flush());
  globalThis.addEventListener('pagehide', flush);
}
