import { config } from '@napplet/sdk';
import { has } from '../../kit/domains.ts';
import { loadStored, savePrefs } from '../../kit/prefs.ts';
import { pushReader } from '../../kit/settings.ts';
import { bounded, watchDefaults, watchRanges, type RangeKey, type WatchPreferences } from '../../../../apps/web/src/watch/preferences.ts';

export type Settings = WatchPreferences & { indexer: string; monitors: string[] };
export const defaults: Settings = { ...watchDefaults, indexer: 'wss://relay.nostr.watch', monitors: [] };
const key = 'network-viz.preferences';
export const ranges = (Object.keys(watchRanges) as RangeKey[]).filter(k => k !== 'zapAmount' && k !== 'retrySeconds');

// NAP-CONFIG (napplet/naps PR #14 @ bed9cb5) Core Subset.
export const schema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    indexer: { type: 'string', maxLength: 512, title: 'NIP-66 relay', default: defaults.indexer, description: 'One wss:// relay that carries monitor reports.' },
    monitors: { type: 'array', maxItems: 256, items: { type: 'string', minLength: 64, maxLength: 64 }, default: [], title: 'Monitor public keys', description: 'Hex public keys. Leave empty for all monitors.' },
    projection: { type: 'string', enum: ['auto', 'globe', 'map'], default: 'auto', title: 'Projection' },
    traces: { type: 'string', enum: ['auto', 'projectile', 'fibre'], default: 'auto', title: 'Traces' },
    ...Object.fromEntries(ranges.map(name => {
      const { label, unit, initial, min, max, step } = watchRanges[name];
      const type = Number.isInteger(min) && Number.isInteger(step) ? 'integer' : 'number';
      return [name, { type, title: label + (unit ? ' (' + unit + ')' : ''), default: initial, minimum: min, maximum: max }];
    })),
  },
} as const;

export function sanitize(values: Record<string, unknown>) {
  const out: Partial<Settings> = {};
  const { indexer, monitors, projection, traces } = values;
  if (typeof indexer === 'string' && indexer.length <= 512 && URL.canParse(indexer)) {
    const url = new URL(indexer);
    if (url.protocol === 'wss:' && url.hostname && !url.username && !url.password && !url.hash && !url.search)
      out.indexer = indexer;
  }
  if (Array.isArray(monitors) && monitors.length <= 256 && monitors.every(k => typeof k === 'string' && /^[a-f0-9]{64}$/i.test(k)))
    out.monitors = [...new Set(monitors.map(k => k.toLowerCase()))];
  if (projection === 'auto' || projection === 'globe' || projection === 'map') out.projection = projection;
  if (traces === 'auto' || traces === 'projectile' || traces === 'fibre') out.traces = traces;
  for (const name of ranges) if (typeof values[name] === 'number') out[name] = bounded(name, values[name]);
  return out;
}

// Start immediately. Initial shell defaults are below stored choices, and
// neither may override a user action made while restoration is in flight.
export function preferences(changed: (value: Settings) => void) {
  let alive = true;
  let restored = false;
  let stored: Partial<Settings> = {};
  let host: Partial<Settings> = {};
  let edits: Partial<Settings> = {};
  let subscription: { close(): void } | undefined;
  function apply() {
    const next = { ...defaults, ...host, ...stored, ...edits };
    next.traceMax = Math.max(next.traceMin, next.traceMax);
    changed(next);
  }
  function change(values: Partial<Settings>) {
    if (!alive) return;
    const patch = sanitize(values);
    if (Object.keys(patch).length === 0) return;
    Object.assign(edits, patch);
    if (restored) savePrefs(key, { ...stored, ...edits });
    apply();
  }
  // Keep the UI responsive while storage loads, then persist the merged object
  // so an early edit cannot erase the other saved choices.
  void loadStored(key).then(values => {
    stored = sanitize(values ?? {});
    restored = true;
    if (Object.keys(edits).length) savePrefs(key, { ...stored, ...edits });
    if (alive && values) apply();
  });
  if (has('config')) {
    const read = pushReader();
    void config.registerSchema(schema).then(() => {
      if (!alive) return;
      subscription = config.subscribe(values => {
        if (!alive) return;
        const push = read(values);
        const patch = sanitize(push.values);
        if (!push.initial) return change(patch);
        host = patch;
        apply();
      });
      if (!alive) subscription.close();
    }).catch(() => { /* Controls remain available in the frame. */ });
  }
  return { change, close() { alive = false; subscription?.close(); } };
}
