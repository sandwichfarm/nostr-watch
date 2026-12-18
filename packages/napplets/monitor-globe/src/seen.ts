// What happened while the napplet was open: the relays a NIP-66 report (30166)
// arrived for, and the monitors that published one (30166 or 1066). Only the
// live feed (kit/data.ts › subscribeReports) is heard here; the history loaded
// at the start never is, so nothing has a ring before something arrives.
// And a monitor's schedule, by its announced frequency, for the monitors layer.

import type { Report } from '../../kit/data.ts';
import { normalizeUrl, type Monitor } from '../../kit/nip66.ts';

/** A report this much older than the session (seconds) is a relay's late echo of history, not news. */
export const SKEW = 300;

export interface Heard {
  /** The relay first seen live by this report (normalised URL). */
  relay?: string;
  /** The monitor first heard from by this report. */
  monitor?: string;
}

export class Session {
  private readonly relays = new Set<string>();
  private readonly monitors = new Set<string>();

  /** `start`: when the session began (unix seconds). */
  constructor(readonly start = Math.floor(Date.now() / 1000)) {}

  /** A report from the live feed. Says what is new. */
  hear(report: Report): Heard {
    const event = report.observation ?? report.delta;
    if (!event || event.seen < this.start - SKEW) return {};
    const heard: Heard = {};
    if (!this.monitors.has(event.monitor)) {
      this.monitors.add(event.monitor);
      heard.monitor = event.monitor;
    }
    if (report.kind === 30166 && report.observation) {
      const url = normalizeUrl(report.observation.url);
      if (!this.relays.has(url)) {
        this.relays.add(url);
        heard.relay = url;
      }
    }
    return heard;
  }

  /** A 30166 arrived for this relay during the session. */
  seen(url: string): boolean {
    return this.relays.has(normalizeUrl(url));
  }

  /** This monitor published during the session. */
  active(pubkey: string): boolean {
    return this.monitors.has(pubkey);
  }

  get relaysSeen(): number {
    return this.relays.size;
  }
}

export type Schedule = 'frequent' | 'hourly' | 'slow' | 'unknown';

/** Words for the legend and the tooltips. */
export const SCHEDULE_WORDS: Record<Schedule, string> = { frequent: 'every ≤15 min', hourly: 'every ≤1 h', slow: 'less often', unknown: 'no schedule' };

/** A monitor's schedule by its announced frequency (seconds). */
export function scheduleOf(monitor: Pick<Monitor, 'frequency'> | undefined): Schedule {
  const f = monitor?.frequency;
  if (!f || f <= 0) return 'unknown';
  if (f <= 900) return 'frequent';
  if (f <= 3600) return 'hourly';
  return 'slow';
}
