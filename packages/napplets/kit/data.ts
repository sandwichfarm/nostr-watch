// Reading NIP-66 through the shell (NAP-OUTBOX, draft, napplet/naps PR #32 @ 8865f73).
//
// The napplet names no relay of its own: it asks the shell for monitor events
// and passes the nostr.watch NIP-66 relays as hints (`options.relays`), which
// the shell may use, replace or ignore under its policy. Monitor data never
// goes through NAP-RELAY. The suite's one NAP-RELAY use is monitor profiles
// (kit/profiles.ts): kind 0 lives on indexer relays the user picks, not on
// the NIP-66 relays, so those relays are named there with `options.relay`.

import { outboxQuery, outboxSubscribe } from '@napplet/sdk';
import { has } from './domains.ts';
import {
  foldMonitors,
  parseDelta,
  parseMonitor,
  parseObservation,
  type Delta,
  type Monitor,
  type NostrEvent,
  type Observation,
} from './nip66.ts';

/** Where nostr.watch monitors publish (apps/gui/config/nip66-relays.json). */
export const NIP66_RELAYS = ['wss://relay.nostr.watch', 'wss://relaypag.es', 'wss://monitorlizard.nostr1.com'];

export class NoOutbox extends Error {
  constructor() {
    super('This shell gives no outbox, so there is no monitor data to read.');
  }
}

export interface Loaded<T> {
  items: T[];
  /** The shell said the result is partial (a relay timed out, a policy dropped one). */
  incomplete: boolean;
}

type Filter = Record<string, unknown>;

async function query(filter: Filter, limit: number, timeoutMs = 10_000): Promise<Loaded<NostrEvent>> {
  if (!has('outbox')) throw new NoOutbox();
  const result = await outboxQuery(filter as never, { relays: NIP66_RELAYS, limit, timeoutMs });
  if (result.error && result.events.length === 0) throw new Error(result.error);
  return { items: result.events.map((r) => r.event as NostrEvent), incomplete: !!result.incomplete || !!result.error };
}

/** Every monitor's latest announcement (kind 10166). */
export async function loadMonitors(): Promise<Loaded<Monitor>> {
  const { items, incomplete } = await query({ kinds: [10166] }, 500);
  return { items: foldMonitors(items.map(parseMonitor).filter((m): m is Monitor => m !== null)), incomplete };
}

/**
 * The created_at of a monitor's newest report (30166 or 1066) since `since`,
 * or null when it has none (kit/activity.ts). One event, a short budget.
 */
export async function loadLatest(monitor: string, since: number): Promise<number | null> {
  const { items } = await query({ kinds: [30166, 1066], authors: [monitor], since, limit: 1 }, 1, 6000);
  const times = items.filter((e) => e.pubkey === monitor).map((e) => e.created_at);
  return times.length ? Math.max(...times) : null;
}

export interface ObservationQuery {
  /** Only these monitors (hex pubkeys). */
  monitors?: string[];
  /** Only this network (`n` tag). */
  network?: string;
  /** Only this relay. */
  url?: string;
  limit?: number;
}

function observationFilter(q: ObservationQuery, kinds: number[]): Filter {
  const filter: Filter = { kinds };
  if (q.monitors?.length) filter.authors = q.monitors;
  if (q.network) filter['#n'] = [q.network];
  if (q.url) filter['#d'] = [q.url, `${q.url}/`];
  return filter;
}

/** Relay status events (kind 30166). */
export async function loadObservations(q: ObservationQuery = {}): Promise<Loaded<Observation>> {
  const { items, incomplete } = await query(observationFilter(q, [30166]), q.limit ?? 5000, 15_000);
  return { items: items.map(parseObservation).filter((o): o is Observation => o !== null), incomplete };
}

/** Recent relay status deltas (kind 1066). */
export async function loadDeltas(q: ObservationQuery & { since?: number } = {}): Promise<Loaded<Delta>> {
  const filter: Filter = { kinds: [1066] };
  if (q.monitors?.length) filter.authors = q.monitors;
  if (q.url) filter['#r'] = [q.url, `${q.url}/`];
  if (q.since) filter.since = q.since;
  const { items, incomplete } = await query(filter, q.limit ?? 1000);
  return { items: items.map(parseDelta).filter((d): d is Delta => d !== null), incomplete };
}

export interface Report {
  kind: 30166 | 1066;
  observation?: Observation;
  delta?: Delta;
}

/**
 * Live reports from now on (30166 and 1066), from the given monitors or all.
 * Returns a function that closes the subscription.
 */
export function subscribeReports(q: ObservationQuery, onReport: (report: Report) => void, onClosed?: (reason?: string) => void): () => void {
  if (!has('outbox')) throw new NoOutbox();
  const filter: Filter = { kinds: [30166, 1066], since: Math.floor(Date.now() / 1000) };
  if (q.monitors?.length) filter.authors = q.monitors;
  const subscription = outboxSubscribe(filter as never, { relays: NIP66_RELAYS, limit: 0 });
  subscription.on('event', (result) => {
    const event = result.event as NostrEvent;
    if (event.kind === 30166) {
      const observation = parseObservation(event);
      if (observation) onReport({ kind: 30166, observation });
    } else if (event.kind === 1066) {
      const delta = parseDelta(event);
      if (delta) onReport({ kind: 1066, delta });
    }
  });
  subscription.on('closed', (reason) => onClosed?.(reason));
  return () => subscription.close();
}
