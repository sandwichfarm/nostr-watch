import { loadStored, savePrefs } from '../../kit/prefs.ts';

// The renderer remembers each projection independently. Its synchronous
// lookups read only this instance's in-memory values.
const key = 'network-viz.zoom';
const levels: Record<string, string> = {};
let restoration: Promise<boolean> | undefined;
let restored = false;

function validLevel(name: string, value: unknown): value is string {
  return /^nostr\.watch\.watch\.zoom\.(globe|map)$/.test(name) &&
    typeof value === 'string' && +value >= 0.66 && +value <= 1.85;
}

export const zoom = {
  getItem(name: string) { return levels[name] ?? null; },
  setItem(name: string, value: string) {
    if (!validLevel(name, value)) return;
    levels[name] = value;
    if (restored) savePrefs(key, levels);
    else void restoreZoom();
  },
};

export function restoreZoom(): Promise<boolean> {
  if (restored) return Promise.resolve(false);
  return restoration ??= (async () => {
    const saved = await loadStored(key);
    const edited = Object.keys(levels).length > 0;
    let changed = false;
    for (const [name, value] of Object.entries(saved ?? {})) {
      if (name in levels || !validLevel(name, value)) continue;
      levels[name] = value;
      changed = true;
    }
    restored = true;
    // Both projection levels must survive a zoom made before restoration.
    if (edited) savePrefs(key, levels);
    return changed;
  })();
}
