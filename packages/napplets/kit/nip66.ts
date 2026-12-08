// NIP-66 events, read into plain records.
//
//   10166  monitor announcement: frequency, checks (c), networks (n), timeouts, geohash (g), ISO-3166 labels
//   30166  relay status, one per (monitor, relay): rtt-*, N, R, s, g, l host.isp / host.as / countryCode …
//   1066   relay status delta: r, T, rtt-open (changed fields only)
//
// Everything here is pure: no domain is called, so it is tested in node.
// Values come from monitors and relay operators: they are text, never markup.

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig?: string;
}

export type Network = 'clearnet' | 'tor' | 'i2p' | 'fips' | 'loki';
export const NETWORKS: Network[] = ['clearnet', 'tor', 'i2p', 'fips'];

export interface Monitor {
  pubkey: string;
  seen: number;
  frequency: number | null;
  checks: string[];
  networks: string[];
  timeouts: Record<string, number>;
  geohash: string | null;
  country: string | null;
  city: string | null;
  client: string | null;
}

export interface Observation {
  /** Normalised relay URL. */
  url: string;
  monitor: string;
  seen: number;
  network: string;
  rtt: { open: number | null; read: number | null; write: number | null };
  nips: string[];
  requires: string[];
  software: string | null;
  version: string | null;
  operator: string | null;
  isp: string | null;
  as: string | null;
  countryCode: string | null;
  country: string | null;
  geohash: string | null;
  languages: string[];
  info: RelayInfo | null;
}

export interface RelayInfo {
  name?: string;
  description?: string;
  contact?: string;
  pubkey?: string;
  software?: string;
  version?: string;
  limitation?: Record<string, unknown>;
}

export interface Delta {
  url: string;
  monitor: string;
  seen: number;
  /** `T` tag: what kind of check produced it. */
  check: string | null;
  open: number | null;
  /** True when the delta says the relay answered. */
  up: boolean;
}

const tag = (event: NostrEvent, key: string): string | null => event.tags.find((t) => t[0] === key)?.[1] ?? null;
const tags = (event: NostrEvent, key: string): string[] => event.tags.filter((t) => t[0] === key && typeof t[1] === 'string').map((t) => t[1]);
const label = (event: NostrEvent, namespace: string): string[] => event.tags.filter((t) => t[0] === 'l' && t[2] === namespace && typeof t[1] === 'string').map((t) => t[1]);
const int = (value: string | null): number | null => {
  if (value === null) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
/** The longest geohash among `g` tags (monitors publish every prefix). */
export function longestGeohash(values: string[]): string | null {
  const valid = values.filter((g) => /^[0-9b-hjkmnp-z]{1,12}$/.test(g));
  return valid.length === 0 ? null : valid.reduce((a, b) => (b.length > a.length ? b : a));
}

/** `wss://Relay.Example/` → `wss://relay.example` (scheme and host lowercase, trailing slash dropped). */
export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  const match = /^(wss?):\/\/([^/?#]+)(.*)$/i.exec(trimmed);
  if (!match) return trimmed;
  const rest = match[3].replace(/\/+$/, '');
  return `${match[1].toLowerCase()}://${match[2].toLowerCase()}${rest}`;
}

/** `wss://relay.example/path` → `relay.example/path` */
export function shortUrl(url: string): string {
  return url.replace(/^wss?:\/\//i, '').replace(/\/$/, '');
}

/** `git+https://github.com/hoytech/strfry.git` → `strfry` */
export function softwareName(software: string | null): string | null {
  if (!software) return null;
  const parts = software.replace(/^git\+/, '').replace(/\.git$/, '').split(/[/:]/).filter(Boolean);
  const last = parts.at(-1) ?? software;
  return last.length > 40 ? last.slice(0, 40) : last;
}

export function parseMonitor(event: NostrEvent): Monitor | null {
  if (event.kind !== 10166) return null;
  const timeouts: Record<string, number> = {};
  for (const t of event.tags) {
    if (t[0] !== 'timeout') continue;
    // both orders are published: ["timeout", "open", "5000"] and ["timeout", "5000", "open"]
    const [a, b] = [t[1], t[2]];
    const ms = int(/^\d+$/.test(a ?? '') ? a : b ?? null);
    const check = /^\d+$/.test(a ?? '') ? b : a;
    if (check && ms !== null) timeouts[check] = ms;
  }
  return {
    pubkey: event.pubkey,
    seen: event.created_at,
    frequency: int(tag(event, 'frequency')),
    checks: [...new Set(tags(event, 'c'))],
    networks: [...new Set(tags(event, 'n'))],
    timeouts,
    geohash: longestGeohash(tags(event, 'g')),
    country: label(event, 'ISO-3166-1').find((v) => /^[A-Z]{2}$/.test(v)) ?? null,
    city: label(event, 'cityName')[0] ?? null,
    client: tag(event, 'client'),
  };
}

function info(content: string): RelayInfo | null {
  if (!content) return null;
  try {
    const value = JSON.parse(content);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 2000) : undefined);
    return {
      name: text(value.name),
      description: text(value.description),
      contact: text(value.contact),
      pubkey: text(value.pubkey),
      software: text(value.software),
      version: text(value.version),
      limitation: value.limitation && typeof value.limitation === 'object' ? value.limitation : undefined,
    };
  } catch {
    return null;
  }
}

export function parseObservation(event: NostrEvent): Observation | null {
  if (event.kind !== 30166) return null;
  const d = tag(event, 'd');
  if (!d) return null;
  const nipInfo = info(event.content);
  return {
    url: normalizeUrl(d),
    monitor: event.pubkey,
    seen: event.created_at,
    network: tag(event, 'n') ?? 'clearnet',
    rtt: { open: int(tag(event, 'rtt-open')), read: int(tag(event, 'rtt-read')), write: int(tag(event, 'rtt-write')) },
    nips: [...new Set(tags(event, 'N'))].sort((a, b) => Number(a) - Number(b)),
    requires: [...new Set(tags(event, 'R'))],
    software: tag(event, 's') ?? nipInfo?.software ?? null,
    version: label(event, 'nip11.version')[0] ?? nipInfo?.version ?? null,
    operator: tag(event, 'p'),
    isp: label(event, 'host.isp')[0] ?? null,
    as: label(event, 'host.as')[0] ?? null,
    countryCode: label(event, 'countryCode').find((v) => /^[A-Z]{2}$/.test(v)) ?? null,
    country: label(event, 'countryName')[0] ?? null,
    geohash: longestGeohash(tags(event, 'g')),
    languages: label(event, 'ISO-639-1'),
    info: nipInfo,
  };
}

export function parseDelta(event: NostrEvent): Delta | null {
  if (event.kind !== 1066) return null;
  const r = tag(event, 'r');
  if (!r) return null;
  const open = int(tag(event, 'rtt-open'));
  return { url: normalizeUrl(r), monitor: event.pubkey, seen: event.created_at, check: tag(event, 'T'), open, up: open !== null };
}

/** Whether a requirement flag is set (`auth`) as opposed to explicitly unset (`!auth`). */
export function requires(observation: Pick<Observation, 'requires'>, flag: string): boolean {
  return observation.requires.includes(flag);
}

export function median(values: (number | null | undefined)[]): number | null {
  const sorted = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function quantile(values: (number | null | undefined)[], q: number): number | null {
  const sorted = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];
}

/** One relay as every monitor sees it: the latest observation from each monitor. */
export interface Relay {
  url: string;
  network: string;
  /** Latest observation per monitor, newest first. */
  observations: Observation[];
  /** The newest observation (for software, host, place). */
  latest: Observation;
  seen: number;
  open: number | null;
  read: number | null;
  write: number | null;
}

/** Fold observations into relays: latest per (monitor, relay), medians across monitors. */
export function foldRelays(observations: Iterable<Observation>): Relay[] {
  const byKey = new Map<string, Observation>();
  for (const o of observations) {
    const key = `${o.monitor} ${o.url}`;
    const known = byKey.get(key);
    if (!known || known.seen < o.seen) byKey.set(key, o);
  }
  const byUrl = new Map<string, Observation[]>();
  for (const o of byKey.values()) (byUrl.get(o.url) ?? byUrl.set(o.url, []).get(o.url)!).push(o);
  return [...byUrl.entries()].map(([url, list]) => {
    list.sort((a, b) => b.seen - a.seen);
    const latest = list[0];
    return {
      url,
      network: latest.network,
      observations: list,
      latest,
      seen: latest.seen,
      open: median(list.map((o) => o.rtt.open)),
      read: median(list.map((o) => o.rtt.read)),
      write: median(list.map((o) => o.rtt.write)),
    };
  });
}

/** Latest announcement per monitor. */
export function foldMonitors(monitors: Iterable<Monitor>): Monitor[] {
  const byKey = new Map<string, Monitor>();
  for (const m of monitors) {
    const known = byKey.get(m.pubkey);
    if (!known || known.seen < m.seen) byKey.set(m.pubkey, m);
  }
  return [...byKey.values()];
}

/** How long ago `seen` was, compactly: 42s, 7m, 3h, 12d. */
export function ago(seen: number, now = Math.floor(Date.now() / 1000)): string {
  const s = Math.max(0, now - seen);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 172800) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** Whether a monitor reported within twice its announced frequency. */
export function isFresh(monitor: Pick<Monitor, 'frequency'>, lastReport: number | null, now = Math.floor(Date.now() / 1000)): boolean {
  if (lastReport === null) return false;
  const window = (monitor.frequency ?? 3600) * 2;
  return now - lastReport <= window;
}
