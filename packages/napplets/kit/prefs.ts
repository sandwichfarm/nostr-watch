// What a napplet remembers between runs (NAP-STORAGE, draft, napplet/naps PR #3
// @ 4f4cf0c): sort order, filters, a globe's selected monitors and controls.
// Without `storage` it remembers for this run only, and says nothing: nothing
// is lost that the user didn't just set.

import { storageGetItem, storageSetItem } from '@napplet/sdk';
import { has } from './domains.ts';

const memory = new Map<string, string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** The stored value merged over `defaults` (unknown keys dropped, wrong types replaced by the default). */
export async function loadPrefs<T extends Record<string, unknown>>(key: string, defaults: T): Promise<T> {
  let raw: string | null = memory.get(key) ?? null;
  if (has('storage')) {
    try {
      raw = await storageGetItem(key);
    } catch {
      raw = null;
    }
  }
  if (!raw) return { ...defaults };
  try {
    return mergePrefs(defaults, JSON.parse(raw));
  } catch {
    return { ...defaults };
  }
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
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      if (has('storage')) storageSetItem(key, text).catch(() => {});
    }, delay),
  );
}
