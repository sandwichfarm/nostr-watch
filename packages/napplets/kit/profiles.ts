// Monitor profiles (kind 0) through the shell's relays (NAP-RELAY, draft,
// napplet/naps PR #2 @ 9f30b35). This is the suite's one NAP-RELAY use, and an
// escape hatch on purpose: a monitor's kind 0 lives on the indexer relays the
// user picks (kit/indexers.ts), not on the NIP-66 relays that NAP-OUTBOX is
// pointed at, so each indexer is asked by name with `options.relay`. Each relay
// gets its own timeout, so one that is down holds up none of the others. The
// newest event per pubkey wins.
//
// Profile content is written by strangers: it is parsed in a try, names are
// cut to 64 characters and only ever set as text, and a picture is kept only
// when it is an https URL. Photo bytes come through NAP-RESOURCE when the shell
// gives it, as a blob: URL; without it there is no photo, only the identicon.
//
// Fallback (NAP-COMMON, draft, napplet/naps PR #67 @ 8cd0eae): once every
// indexer has answered or timed out, any pubkey still without a profile is
// asked of `common.getProfile`, which looks it up through the shell's own
// relays. A shell that gives `common` but not `relay` is asked directly.
//
// `relay`, `common` and `resource` are optional domains. Without `relay` and
// `common` nothing is asked and the names stay short npubs. Profiles are cached in storage so a
// reload paints names at once.

import { commonGetProfile, relaySubscribe, resourceBytes } from '@napplet/sdk';
import { has } from './domains.ts';
import { loadPrefs, savePrefs } from './prefs.ts';

export interface Profile {
  pubkey: string;
  /** created_at of the kind 0 it came from. */
  at: number;
  name: string | null;
  /** An https URL, or null. */
  picture: string | null;
}

export const NAME_MAX = 64;
const PICTURE_MAX = 2048;
/** How long one indexer may take before it is given up on. */
export const RELAY_TIMEOUT_MS = 6000;
const HEX = /^[0-9a-f]{64}$/;
/** How many `common.getProfile` lookups run at once. */
const COMMON_PARALLEL = 4;

/** Whether profiles can be looked up at all. */
function lookups(): boolean {
  return has('relay') || has('common');
}

/** The display name: `display_name`, else `name`, trimmed, control characters dropped, at most 64 characters. */
function nameOf(value: Record<string, unknown>): string | null {
  for (const key of ['display_name', 'name', 'displayName']) {
    const raw = value[key];
    if (typeof raw !== 'string') continue;
    const clean = raw.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '').trim();
    if (clean) return [...clean].slice(0, NAME_MAX).join('');
  }
  return null;
}

/** An https picture URL, or null. */
export function httpsPicture(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > PICTURE_MAX) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** A kind 0 event as a profile, or null when it is not one. */
export function parseProfile(event: { kind?: unknown; pubkey?: unknown; created_at?: unknown; content?: unknown }): Profile | null {
  if (event.kind !== 0 || typeof event.pubkey !== 'string' || !HEX.test(event.pubkey)) return null;
  if (typeof event.created_at !== 'number' || !Number.isFinite(event.created_at) || typeof event.content !== 'string') return null;
  let value: unknown;
  try {
    value = JSON.parse(event.content);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return { pubkey: event.pubkey, at: event.created_at, name: nameOf(record), picture: httpsPicture(record.picture) };
}

/**
 * A `common.getProfile` result as a profile: the raw kind 0 when the shell
 * returns it, else its parsed profile data (dated 0, so any kind 0 from an
 * indexer replaces it). Null when there is nothing usable.
 */
export function profileFromCommon(pubkey: string, result: unknown): Profile | null {
  if (!HEX.test(pubkey) || !result || typeof result !== 'object') return null;
  const r = result as { ok?: unknown; profile?: unknown; result?: { event?: unknown } };
  if (r.ok !== true) return null;
  const event = r.result?.event as Parameters<typeof parseProfile>[0] | undefined;
  const parsed = event ? parseProfile(event) : null;
  if (parsed && parsed.pubkey === pubkey) return parsed;
  if (!r.profile || typeof r.profile !== 'object' || Array.isArray(r.profile)) return null;
  const data = r.profile as Record<string, unknown>;
  const name = nameOf({ display_name: data.displayName, name: data.name });
  const picture = httpsPicture(data.picture);
  return name || picture ? { pubkey, at: 0, name, picture } : null;
}

/** The newer of two profiles of one pubkey (`known` wins a tie). */
export function newer(known: Profile | undefined, next: Profile): Profile {
  return known && known.at >= next.at ? known : next;
}

// ---- the store

const CACHE = 'profiles';
const CACHE_MAX = 300;
const profiles = new Map<string, Profile>();
const listeners = new Set<(pubkeys: string[]) => void>();
const wanted = new Set<string>();
const asked = new Set<string>();
let relays: string[] = [];
let ready: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;

/** The profile known for `pubkey`, if any. */
export function profileOf(pubkey: string): Profile | undefined {
  return profiles.get(pubkey);
}

/** Hear which pubkeys' profiles changed. Returns an unsubscriber. */
export function onProfiles(listener: (pubkeys: string[]) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(pubkeys: string[]): void {
  if (pubkeys.length) for (const listener of listeners) listener(pubkeys);
}

function take(profile: Profile): boolean {
  const known = profiles.get(profile.pubkey);
  const next = newer(known, profile);
  if (next === known) return false;
  profiles.set(profile.pubkey, next);
  return true;
}

/** Cached entries: `[at, name, picture]` by pubkey; anything malformed is dropped. */
export function readCache(items: unknown): Profile[] {
  if (!items || typeof items !== 'object' || Array.isArray(items)) return [];
  const out: Profile[] = [];
  for (const [pubkey, entry] of Object.entries(items as Record<string, unknown>)) {
    if (!HEX.test(pubkey) || !Array.isArray(entry)) continue;
    const [at, name, picture] = entry;
    if (typeof at !== 'number' || !Number.isFinite(at)) continue;
    out.push({ pubkey, at, name: typeof name === 'string' && name ? [...name].slice(0, NAME_MAX).join('') : null, picture: httpsPicture(picture) });
  }
  return out;
}

function saveCache(): void {
  const newest = [...profiles.values()].sort((a, b) => b.at - a.at).slice(0, CACHE_MAX);
  savePrefs(CACHE, { items: Object.fromEntries(newest.map((p) => [p.pubkey, [p.at, p.name ?? '', p.picture ?? '']])) }, 1000);
}

function init(): Promise<void> {
  ready ??= (async () => {
    if (!lookups()) return;
    const cached = readCache((await loadPrefs(CACHE, { items: {} as Record<string, unknown> })).items);
    for (const profile of cached) take(profile);
    emit(cached.map((p) => p.pubkey));
  })();
  return ready;
}

/**
 * Ask the indexers for these pubkeys' profiles (batched with other calls in
 * the same turn). A pubkey already asked of the current indexers isn't asked
 * again. A no-op without `relay`.
 */
export function wantProfiles(pubkeys: Iterable<string>): void {
  if (!lookups()) return;
  let added = false;
  for (const pubkey of pubkeys) {
    if (!HEX.test(pubkey) || wanted.has(pubkey)) continue;
    wanted.add(pubkey);
    added = true;
  }
  if (added) schedule();
}

function schedule(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void ask(), 0);
}

/** Use these indexer relays from now on; every wanted pubkey is asked again. */
export function setProfileRelays(next: string[]): void {
  const same = next.length === relays.length && next.every((url, i) => url === relays[i]);
  relays = [...next];
  if (same) return;
  generation++;
  asked.clear();
  if (wanted.size) schedule();
}

async function ask(): Promise<void> {
  await init();
  const authors = [...wanted].filter((pubkey) => !asked.has(pubkey));
  if (authors.length === 0) return;
  const mine = generation;
  const indexers = has('relay') ? relays : [];
  if (indexers.length === 0 && !has('common')) return;
  for (const pubkey of authors) asked.add(pubkey);
  if (indexers.length === 0) return void askCommon(authors, mine);
  let open = indexers.length;
  const done = () => {
    if (--open === 0) void askCommon(authors, mine);
  };
  for (const relay of indexers) queryRelay(relay, authors, mine, done);
}

/** NAP-COMMON fallback for the pubkeys the indexers did not resolve. */
async function askCommon(authors: string[], mine: number): Promise<void> {
  if (!has('common') || mine !== generation) return;
  const queue = authors.filter((pubkey) => !profiles.has(pubkey));
  const worker = async () => {
    for (let pubkey = queue.shift(); pubkey; pubkey = queue.shift()) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const result = await Promise.race([
        commonGetProfile(pubkey).catch(() => null),
        new Promise<null>((resolve) => (timeout = setTimeout(() => resolve(null), RELAY_TIMEOUT_MS))),
      ]);
      clearTimeout(timeout);
      if (mine !== generation) return;
      const profile = profileFromCommon(pubkey, result);
      if (profile && take(profile)) {
        saveCache();
        emit([pubkey]);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(COMMON_PARALLEL, queue.length) }, worker));
}

/** One indexer, on its own clock: closed on EOSE or after RELAY_TIMEOUT_MS. */
function queryRelay(relay: string, authors: string[], mine: number, done: () => void): void {
  const want = new Set(authors);
  let closed = false;
  let subscription: { close(): void } | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    done();
    try {
      subscription?.close();
    } catch {
      // already gone
    }
  };
  const timeout = setTimeout(close, RELAY_TIMEOUT_MS);
  const changed: string[] = [];
  const flush = () => {
    if (changed.length === 0) return;
    saveCache();
    emit(changed.splice(0));
  };
  try {
    subscription = relaySubscribe(
      { kinds: [0], authors } as never,
      (result) => {
        if (closed || mine !== generation) return;
        const event = (result as { event?: unknown })?.event as Parameters<typeof parseProfile>[0] | undefined;
        const profile = event ? parseProfile(event) : null;
        if (!profile || !want.has(profile.pubkey)) return;
        if (take(profile)) {
          changed.push(profile.pubkey);
          queueMicrotask(flush);
        }
      },
      () => {
        flush();
        close();
      },
      { relay },
    );
    if (closed) subscription.close();
  } catch {
    close();
  }
}

// ---- photos (NAP-RESOURCE)

const photos = new Map<string, Promise<string | null>>();

/** A blob: URL for `picture`, through the shell's resource pipeline, or null (no `resource`, or it failed). */
export function photoURL(picture: string | null): Promise<string | null> {
  if (!picture || !has('resource')) return Promise.resolve(null);
  let found = photos.get(picture);
  if (!found) {
    found = resourceBytes(picture)
      .then((blob) => (blob.size > 0 && blob.size <= 4_000_000 && (!blob.type || blob.type.startsWith('image/')) ? URL.createObjectURL(blob) : null))
      .catch(() => null);
    photos.set(picture, found);
  }
  return found;
}

/** For tests: forget everything. */
export function resetProfiles(): void {
  profiles.clear();
  wanted.clear();
  asked.clear();
  photos.clear();
  relays = [];
  ready = null;
  generation++;
}
