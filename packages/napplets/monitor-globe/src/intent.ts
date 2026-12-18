// What `napplet:monitor-globe/open?…` asks for, checked: the sender is another
// napplet, so every value is read as if it could be anything. What can't be
// understood is named in `ignored` and the rest still applies.
//
//   monitor      one monitor (hex, npub or nprofile)
//   monitors     several, comma-separated: shown together
//   relay        a ws(s):// URL: the relay layer, this relay and who reported it
//   mode cycle projection animation zoom layer relays-list
//                the settings of those names (src/params.ts)

import { decode } from 'nostr-tools/nip19';
import { sanitize, type ParamDef, type Values } from '../../kit/globe/params.ts';
import { listParam } from '../../kit/links.ts';
import type { Mode } from './model.ts';

export interface Command {
  /** Add to what is shown and go there. */
  monitor: string | null;
  /** Show exactly these. */
  monitors: string[];
  settings: Values;
  /** `name=value` of what was not understood. */
  ignored: string[];
}

const MAX_MONITORS = 64;
const SETTINGS = ['layer', 'mode', 'cycle', 'projection', 'animation', 'zoom', 'relays-list'];
const ALIASES: Record<string, Record<string, string>> = {
  projection: { '3d': 'globe', map: 'flat', '2d': 'flat', equirectangular: 'flat' },
  'relays-list': { true: 'show', false: 'hide' },
  layer: { reports: 'monitor' },
};

/** The hex pubkey of a hex key, npub or nprofile (with or without `nostr:`), or null. */
export function pubkeyOf(text: string): string | null {
  const value = text.trim().replace(/^nostr:/i, '').toLowerCase();
  if (/^[0-9a-f]{64}$/.test(value)) return value;
  if (!/^(npub|nprofile)1/.test(value)) return null;
  try {
    const found = decode(value);
    if (found.type === 'npub') return found.data;
    return found.type === 'nprofile' ? found.data.pubkey : null;
  } catch {
    return null;
  }
}

/** Each key of a comma-separated list once, and what was not one. */
export function pubkeysOf(text: string | undefined): { pubkeys: string[]; bad: string[] } {
  const pubkeys = new Set<string>();
  const bad: string[] = [];
  for (const item of listParam(text)) {
    const pubkey = pubkeyOf(item);
    if (pubkey) pubkeys.add(pubkey);
    else bad.push(item);
  }
  return { pubkeys: [...pubkeys].slice(0, MAX_MONITORS), bad };
}

const short = (name: string, value: string) => `${name}=${value.length > 24 ? `${value.slice(0, 23)}…` : value}`;

export function commandOf(params: Record<string, string>, defs: ParamDef[], mode: Mode): Command {
  const ignored: string[] = [];
  const asked: Record<string, unknown> = {};
  for (const name of SETTINGS) {
    const text = params[name]?.trim();
    if (!text) continue;
    const def = defs.find((d) => d.key === name)!;
    const value = text.toLowerCase();
    const read = def.type === 'number' ? Number(value) : (ALIASES[name]?.[value] ?? value);
    if (Object.keys(sanitize([def], { [name]: read })).length) asked[name] = read;
    else ignored.push(short(name, text));
  }

  const one = pubkeysOf(params.monitor);
  const many = pubkeysOf(params.monitors);
  ignored.push(...one.bad.map((b) => short('monitor', b)), ...many.bad.map((b) => short('monitors', b)));
  // `monitor=a,b` is a list however it was spelled
  let [monitor, monitors] = one.pubkeys.length > 1 ? [null, [...new Set([...one.pubkeys, ...many.pubkeys])]] : [one.pubkeys[0] ?? null, many.pubkeys];
  if (monitor && monitors.length) [monitor, monitors] = [null, [...new Set([monitor, ...monitors])]];
  if (!monitor && monitors.length === 1) [monitor, monitors] = [monitors[0], []];

  const relay = params.relay?.trim();
  if (relay) {
    if (/^wss?:\/\/[^\s]{1,500}$/i.test(relay)) Object.assign(asked, { relay, layer: asked.layer ?? 'relay' });
    else ignored.push(short('relay', relay));
  }

  // a monitor is asked for to be seen: its reports, for as long as the user likes
  if (monitor || monitors.length) asked.layer ??= 'monitor';
  if (monitors.length) asked.mode ??= 'many';
  if (monitor && mode === 'cycle') asked.mode ??= 'one';
  return { monitor, monitors, settings: sanitize(defs, asked), ignored };
}
