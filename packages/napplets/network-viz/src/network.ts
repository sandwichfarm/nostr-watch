import { relay } from '@napplet/sdk';
import type { NostrEvent } from 'nostr-tools/pure';
import { decodeGeohash } from '../../kit/geo.ts';
import { parseMonitor } from '../../kit/nip66.ts';
import { shortKey, text } from '../../../../apps/web/src/domain/format.ts';
import { normalizeRelayUrl } from '../../../../apps/web/src/domain/relay-path.ts';
import { CHANGE_FIELDS } from '../../../../apps/web/src/snapshot/changes.ts';
import { eventDecoder } from '../../../../apps/web/src/watch/events.ts';
import type { Station, WatchEvent, WatchRelay, WatchSeed } from '../../../../apps/web/src/watch/model.ts';
import { Programme } from '../../../../apps/web/src/watch/programme.ts';
import type { Settings } from './settings.ts';

const now = () => Math.floor(Date.now() / 1000);
const REPORTS = 8192;
const CHANGES = 1024;
const MONITORS = 256;

// The shell handles event verification and transport. Constrain the shape and
// size of untrusted monitor data before passing it to the Live presentation.
function eventSize(e: NostrEvent, authors: string[]) {
  if (!e || ![10166, 30166, 1066].includes(e.kind) || !/^[a-f0-9]{64}$/.test(e.pubkey) ||
      (authors.length && !authors.includes(e.pubkey)) || !Number.isSafeInteger(e.created_at) ||
      e.created_at <= 0 || e.created_at > now() + 30 || typeof e.content !== 'string' ||
      e.content.length > 131072 || !Array.isArray(e.tags) || e.tags.length > 2048) return 0;
  let size = e.content.length + 256;
  for (const tag of e.tags) {
    if (!Array.isArray(tag) || tag.length > 256) return 0;
    for (const field of tag) {
      if (typeof field !== 'string' || field.length > 4096) return 0;
      size += field.length + 8;
      if (size > 196608) return 0;
    }
  }
  return size;
}

export class Network {
  readonly seed: WatchSeed;
  readonly programme: Programme;
  geography = 0;
  private stations = new Map<string, Station>();
  private announced = new Map<string, number>();
  private observed = new Map<string, WatchEvent>();
  private reports = new Map<string, WatchEvent>();
  readonly recent: WatchEvent[] = [];

  constructor(events: NostrEvent[], at: number, minutes: number) {
    this.seed = {
      at, monitors: [], operators: {}, relays: [], observations: [], software: [], changes: [],
      network: { relays: 0, online: 0, offline: 0, stale: 0, monitors: 0, operators: 0, software: 0, medianOpen: null },
    };
    const software = new Map<string, WatchSeed['software'][number]>();
    // Catch-up establishes the software baseline before any live version
    // comparisons. Relay history powers replay, never a burst of new releases.
    for (const raw of events.sort((a, b) => a.created_at - b.created_at)) {
      const report = this.observe(raw);
      if (!report) continue;
      const { family, version } = report.relay;
      if (family && version && raw.created_at <= at) {
        const key = family.toLowerCase();
        const item = software.get(key) ?? { family, versions: Object.create(null), url: null, relays: 0 };
        item.versions[version] = (item.versions[version] ?? 0) + 1;
        software.set(key, item);
      }
      if (raw.created_at >= at - minutes * 60) this.recent.push(report);
    }
    this.seed.software = [...software.values()];
    const sources = new Map(this.stations);
    for (const { monitor } of this.reports.values()) sources.set(monitor.key, monitor);
    this.seed.monitors = [...sources.values()];
    this.seed.relays = this.relays();
    const urls = new Map(this.seed.relays.map((r, i) => [r.url, i]));
    const keys = new Map(this.seed.monitors.map((m, i) => [m.key, i]));
    for (const { relay, monitor, at, ms } of this.reports.values()) {
      const url = urls.get(relay.url);
      if (url !== undefined) this.seed.observations.push([url, keys.get(monitor.key)!, at, ms]);
    }
    this.programme = new Programme(this.seed, []);
    for (const event of this.recent) this.programme.enqueue(event);
  }

  get hasReports() { return this.observed.size > 0; }
  markers() { return [...this.stations.values()]; }

  relays(): WatchRelay[] {
    return Array.from(this.observed.values(), event => event.relay);
  }

  overview() {
    const relays = this.relays();
    const networks = new Map<string, number>();
    for (const r of relays) networks.set(r.network, (networks.get(r.network) ?? 0) + 1);
    const times = Array.from(this.reports.values()).flatMap(e => e.ms === null ? [] : [e.ms]).sort((a, b) => a - b);
    return {
      relays: relays.length, checks: this.reports.size,
      monitors: new Set(Array.from(this.reports.values(), e => e.monitor.key)).size,
      median: times.length ? Math.round((times[(times.length - 1) >> 1] + times[times.length >> 1]) / 2) : null,
      networks: [...networks].sort((a, b) => b[1] - a[1]),
    };
  }

  private observe(raw: NostrEvent) {
    const key = raw.pubkey;
    const station = this.stations.get(key) ?? { key, name: shortKey(key), geo: null };
    const event = raw.kind === 10166 ? null : this.decode(raw);
    if (!event && raw.kind !== 10166) return;
    this.stations.delete(key);
    this.stations.set(key, station);
    if (this.stations.size > 2 * MONITORS) {
      const first = this.stations.keys().next().value!;
      this.announced.delete(first);
      this.stations.delete(first);
    }
    if (!event) {
      if (raw.created_at <= (this.announced.get(key) ?? 0)) return;
      const m = parseMonitor(raw);
      const p = decodeGeohash(m?.geohash);
      station.geo = p ? [p[1], p[0]] : null;
      station.name = text(m?.city, 64) || shortKey(key);
      this.announced.set(key, raw.created_at);
      this.geography++;
      return;
    }
    event.monitor = station;
    if (!['clearnet', 'tor', 'i2p', 'fips', 'loki'].includes(event.relay.network)) event.relay.network = 'other';
    const url = event.relay.url;
    if (event.kind === 'check') {
      const pair = key + url;
      if (event.at <= (this.reports.get(pair)?.at ?? 0)) return;
      this.reports.delete(pair);
      this.reports.set(pair, event);
      if (this.reports.size > REPORTS) this.reports.delete(this.reports.keys().next().value!);
    }
    const previous = this.observed.get(url);
    if (event.at >= (previous?.at ?? 0)) {
      if (previous?.relay.geo?.join() !== event.relay.geo?.join()) this.geography++;
      this.observed.delete(url);
      this.observed.set(url, event);
      if (this.observed.size > REPORTS) {
        this.observed.delete(this.observed.keys().next().value!);
        this.geography++;
      }
    }
    return event;
  }

  // Live normally starts with the site's relay snapshot. Supply just the
  // matching record from our rolling window, including for sparse 1066s.
  private decode(raw: NostrEvent) {
    const field = raw.kind === 30166 ? 'd' : 'r';
    const url = normalizeRelayUrl(raw.tags.find(tag => tag[0] === field)?.[1]);
    if (!url) return;
    const prior = this.observed.get(url);
    const relays = prior && prior.at <= raw.created_at ? [prior.relay] : [];
    return eventDecoder({ ...this.seed, monitors: [], relays })(raw);
  }

  push(raw: NostrEvent) {
    const event = this.observe(raw);
    if (event) this.programme.enqueue(event);
    return event;
  }
}

// Each stream has its own budget on the same named index. In particular,
// busy checks must not crowd older location announcements out of catch-up.
export function listen(settings: Settings, start: (data: Network) => void,
    receive: (event: NostrEvent) => void, failed: () => void) {
  const at = now();
  const authors = settings.monitors;
  const by = authors.length ? { authors } : {};
  const initial: NostrEvent[] = [];
  let active = true;
  let live = false;
  let expired = false;
  let available = 32 * 1024 * 1024;
  const changes = { kinds: [1066], limit: CHANGES, since: at - settings.lookbackMinutes * 60, ...by };
  const streams = [
    [{ kinds: [10166], limit: MONITORS, ...by }],
    [{ kinds: [30166], limit: REPORTS, since: at - 86400, ...by }],
    [{ ...changes, '#O': ['init'] }, { ...changes, '#C': [...CHANGE_FIELDS] }],
  ];
  const subscriptions: ReturnType<typeof relay.subscribe>[] = [];
  let pending = streams.length;
  const ready = () => {
    if (!active || live) return;
    clearTimeout(deadline);
    live = true;
    start(new Network(initial, at, settings.lookbackMinutes));
    initial.length = 0;
  };
  const deadline = setTimeout(() => {
    expired = true;
    if (initial.length) ready();
    else if (active && !live) failed();
  }, settings.responseSeconds * 1000);
  const close = () => {
    active = false;
    clearTimeout(deadline);
    for (const sub of subscriptions.splice(0)) sub.close();
  };
  try {
    for (const filters of streams) {
      let caughtUp = false;
      let remaining = filters.reduce((sum, filter) => sum + filter.limit, 0);
      subscriptions.push(relay.subscribe(filters, ({ event }) => {
        if (!active) return;
        const size = eventSize(event, authors);
        if (!size) return;
        if (!live) {
          if (!caughtUp && remaining-- <= 0) return;
          available -= size;
          if (available < 0) ready();
          else {
            initial.push(event);
            if (expired) ready();
            return;
          }
        }
        if (event.kind === 10166 || event.created_at >= now() - settings.lookbackMinutes * 60) {
          receive(event);
        }
      }, () => {
        if (caughtUp) return;
        caughtUp = true;
        if (--pending === 0) ready();
      }, { relay: settings.indexer }));
    }
  } catch {
    close();
    failed();
  }
  return close;
}
