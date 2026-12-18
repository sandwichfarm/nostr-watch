// Links between napplets (NAP-INTENT, merged, napplet/naps master @ 005a70f).
//
// A link opens `napplet:<archetype>/open?<params>` and recommends the
// nostr.watch napplet for it with a handler hint (`35129:<publisher>:<name>`).
// The shell decides: the user's default handler wins over the hint. A napplet
// may only link to what the registry says it links to, so navigation stays
// unidirectional; anything else throws here, before it reaches the shell.
//
// Every request shows what happened to it, keyed by its intent URI:
//   sending  from the click until `intent.invoke` returns: the link dims, its
//            badge says "opening…", and a thin beam runs across the top.
//   sent     `ok: true`: the shell accepted delivery (not that the target
//            opened). "sent ✓" holds for 20s, or until this document is hidden.
//   failed   the shell's error, short, for 4s.
// A repeat click while sending or sent sends nothing: the link shakes and
// gets the same answer.

import { intentOnDelivery, intentOpen, type IntentResult } from '@napplet/sdk';
import { has } from './domains.ts';
import { addressOf, MANIFEST_RELAYS, REGISTRY, type NappletName } from './registry.ts';

export type Params = Record<string, string | number | null | undefined>;

/** `napplet:<archetype>/open?a=1&b=2`: only advertised params, empty values dropped, values percent-encoded. */
export function uriOf(to: NappletName, params: Params = {}): string {
  const { archetype, params: advertised } = REGISTRY[to];
  const query = advertised
    .filter((name) => params[name] !== undefined && params[name] !== null && String(params[name]) !== '')
    .map((name) => `${name}=${encodeURIComponent(String(params[name]))}`)
    .join('&');
  for (const name of Object.keys(params)) if (!advertised.includes(name)) throw new Error(`${to} takes no ${name}`);
  return `napplet:${archetype}/open${query ? `?${query}` : ''}`;
}

export function canLink(from: NappletName, to: NappletName): boolean {
  return REGISTRY[from].links.includes(to);
}

// ---- feedback state (no DOM: kit/links.test.ts drives it with fake timers) ----

export type Phase = 'sending' | 'sent' | 'failed';

export interface Request {
  phase: Phase;
  /** The one request for this URI: a repeat click gets it back. */
  promise: Promise<IntentResult>;
  result?: IntentResult;
}

/** How long "sent ✓" holds (unless the document is hidden first), and how long a failure shows. */
export const SENT_HOLD_MS = 20_000;
export const FAILED_HOLD_MS = 4_000;

function failure(error: unknown): IntentResult {
  return { ok: false, error: error instanceof Error ? error.message : String(error) };
}

/**
 * The requests in flight or held, by intent URI. `send` runs once per URI
 * until its answer clears; `onChange` hears every phase change (entry
 * undefined when it clears) and every swallowed repeat.
 */
export class Feedback {
  private entries = new Map<string, Request & { timer?: ReturnType<typeof setTimeout> }>();

  constructor(private onChange: (uri: string, request: Request | undefined, repeat: boolean) => void = () => {}) {}

  get(uri: string): Request | undefined {
    return this.entries.get(uri);
  }

  /** Requests still waiting for the shell. */
  inFlight(): number {
    let count = 0;
    for (const entry of this.entries.values()) if (entry.phase === 'sending') count++;
    return count;
  }

  request(uri: string, send: () => Promise<IntentResult>): { promise: Promise<IntentResult>; repeat: boolean } {
    const existing = this.entries.get(uri);
    if (existing && existing.phase !== 'failed') {
      this.onChange(uri, existing, true);
      return { promise: existing.promise, repeat: true };
    }
    if (existing?.timer !== undefined) clearTimeout(existing.timer);
    let sent: Promise<IntentResult>;
    try {
      sent = send();
    } catch (error) {
      sent = Promise.resolve(failure(error));
    }
    const entry: Request & { timer?: ReturnType<typeof setTimeout> } = { phase: 'sending', promise: Promise.resolve(failure('pending')) };
    entry.promise = sent.then(
      (result) => result,
      (error: unknown) => failure(error),
    ).then((result) => {
      if (this.entries.get(uri) === entry) {
        entry.result = result;
        entry.phase = result.ok ? 'sent' : 'failed';
        entry.timer = setTimeout(() => this.clear(uri, entry), result.ok ? SENT_HOLD_MS : FAILED_HOLD_MS);
        this.onChange(uri, entry, false);
      }
      return result;
    });
    this.entries.set(uri, entry);
    this.onChange(uri, entry, false);
    return { promise: entry.promise, repeat: false };
  }

  /** The document was hidden: the user has gone to look, so held "sent" answers clear. */
  hidden(): void {
    for (const [uri, entry] of [...this.entries]) if (entry.phase === 'sent') this.clear(uri, entry);
  }

  private clear(uri: string, entry: Request & { timer?: ReturnType<typeof setTimeout> }): void {
    if (this.entries.get(uri) !== entry) return;
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    this.entries.delete(uri);
    this.onChange(uri, undefined, false);
  }
}

/** The badge's words: the shell's error cut to fit beside a link. */
export function badgeText(request: Request): string {
  if (request.phase === 'sending') return 'opening…';
  if (request.phase === 'sent') return 'sent ✓';
  const error = request.result && !request.result.ok ? request.result.error : 'failed';
  return error.length > 24 ? `${error.slice(0, 23)}…` : error || 'failed';
}

// ---- feedback on the page ----

const feedback = new Feedback((uri, request, repeat) => paint(uri, request, repeat));
const badges = new WeakMap<Element, HTMLElement>();
let beam: HTMLElement | undefined;
let gesture: { target: Element; at: number } | undefined;

const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function linksFor(uri: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[data-intent="${CSS.escape(uri)}"]`)];
}

function paintLink(el: HTMLElement, request: Request | undefined): void {
  el.classList.toggle('pending', request?.phase === 'sending');
  el.classList.toggle('sent', request?.phase === 'sent');
  el.classList.toggle('failed', request?.phase === 'failed');
  let badge = badges.get(el);
  if (!request) {
    badge?.remove();
    badges.delete(el);
    return;
  }
  if (!badge) {
    badge = document.createElement('span');
    badges.set(el, badge);
  }
  badge.className = `lnk-badge ${request.phase}`;
  badge.textContent = badgeText(request);
  badge.title = request.result && !request.result.ok ? `The shell did not take it: ${request.result.error}` : request.phase === 'sent' ? 'The shell accepted it' : 'Waiting for the shell';
  if (badge.previousElementSibling !== el) {
    if (el.parentNode) el.after(badge);
    // a link painted while its row is built: place the badge once the row is in
    else queueMicrotask(() => el.parentNode && badges.get(el) === badge && el.after(badge!));
  }
}

function shake(el: Element): void {
  if (typeof el.animate !== 'function') return;
  if (reducedMotion()) el.animate([{ opacity: 0.4 }, { opacity: 1 }], 220);
  else el.animate([{ transform: 'translateX(-2px)' }, { transform: 'translateX(2px)' }, { transform: 'none' }], 180);
}

function paintBeam(): void {
  const busy = feedback.inFlight() > 0;
  if (busy && !beam) {
    beam = document.createElement('div');
    beam.className = 'intent-beam';
    beam.setAttribute('aria-hidden', 'true');
    beam.dataset.testid = 'intent-beam';
  }
  if (beam) {
    if (busy && !beam.isConnected) document.body.append(beam);
    beam.hidden = !busy;
  }
}

function paint(uri: string, request: Request | undefined, repeat: boolean): void {
  if (typeof document === 'undefined') return;
  for (const el of linksFor(uri)) {
    if (repeat) shake(el);
    else paintLink(el, request);
  }
  paintBeam();
}

/** A row (or any `[data-link-host]`) flashes when something with no room for a badge opens a link. */
function flash(host: Element): void {
  host.classList.remove('link-flash');
  void (host as HTMLElement).offsetWidth;
  host.classList.add('link-flash');
  setTimeout(() => host.classList.remove('link-flash'), 1200);
}

/** The element the user just clicked or pressed a key on, when `openNapplet` is not told. */
function recentGesture(): Element | undefined {
  if (!gesture || performance.now() - gesture.at > 1500) return undefined;
  const { target } = gesture;
  // Enter on a table lands on the table: the selected row is what opens
  return target.closest('tr, [data-link-host]') ? target : (target.querySelector('tr[aria-selected="true"]') ?? target);
}

if (typeof document !== 'undefined') {
  const note = (event: Event) => {
    if (event.target instanceof Element) gesture = { target: event.target, at: performance.now() };
  };
  document.addEventListener('pointerdown', note, true);
  document.addEventListener('keydown', note, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) feedback.hidden();
  });
}

/**
 * Open `to` through the shell. A request already sending or sent for the same
 * URI is not sent again: its promise (or held answer) comes back. `origin` is
 * the element the user acted on; without it, the last element clicked or keyed
 * in the past moment stands in. Its row flashes.
 */
export async function openNapplet(from: NappletName, to: NappletName, params: Params = {}, origin?: Element): Promise<IntentResult> {
  if (!canLink(from, to)) throw new Error(`${from} does not link to ${to}: navigation is unidirectional (kit/registry.ts)`);
  if (!has('intent')) return { ok: false, error: 'no intent' };
  const uri = uriOf(to, params);
  const source = origin ?? recentGesture();
  const { promise, repeat } = feedback.request(uri, () =>
    intentOpen(uri, {
      handlerHint: { address: addressOf(to), relays: MANIFEST_RELAYS },
      behavior: { focus: true, reuse: true },
    }),
  );
  const host = source && !source.closest('.lnk') ? source.closest('tr, [data-link-host]') : null;
  if (host) {
    if (repeat) shake(host);
    else flash(host);
  }
  return promise;
}

/**
 * A link element: a button that opens `to` when the shell gives `intent`,
 * plain text otherwise. `onResult` hears whether the shell took it.
 */
export function link(
  from: NappletName,
  to: NappletName,
  params: Params,
  text: string,
  options: { title?: string; onResult?: (result: IntentResult) => void; className?: string } = {},
): HTMLElement {
  if (!canLink(from, to)) throw new Error(`${from} does not link to ${to}`);
  if (!has('intent')) {
    const span = document.createElement('span');
    span.className = `lnk ${options.className ?? ''}`.trim();
    span.textContent = text;
    return span;
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `lnk ${options.className ?? ''}`.trim();
  button.dataset.link = to;
  button.textContent = text;
  button.title = options.title ?? `Open in ${to}`;
  let uri: string | undefined;
  try {
    uri = uriOf(to, params);
  } catch {
    // bad params throw on click, as before
  }
  if (uri) {
    button.dataset.intent = uri;
    // a row rebuilt mid-request shows where its request stands
    const request = feedback.get(uri);
    if (request) paintLink(button, request);
  }
  button.addEventListener('click', async (event) => {
    event.stopPropagation();
    const result = await openNapplet(from, to, params, button).catch((error: unknown) => failure(error));
    options.onResult?.(result);
  });
  return button;
}

/** A payload value as a query would carry it: text, a number or boolean, or a list of them joined with commas. Anything else is null. */
export function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return String(value);
  if (!Array.isArray(value)) return null;
  const items = value.map((item) => (Array.isArray(item) ? null : textOf(item)));
  return items.includes(null) ? null : items.join(',');
}

export interface Opened {
  /** Advertised params that arrived, as text. */
  params: Record<string, string>;
  sender: string;
}

/**
 * Hear `napplet:<archetype>/open` for this napplet. The payload is checked
 * against the advertised params: unknown names are dropped, values become
 * text of at most `maxLength` characters (NAP-INTENT: the target validates).
 */
export function onOpen(name: NappletName, handler: (opened: Opened) => void, maxLength = 4096): () => void {
  if (!has('intent')) return () => {};
  const { archetype, params: advertised } = REGISTRY[name];
  const convention = `napplet:${archetype}/open`;
  const subscription = intentOnDelivery((delivery) => {
    if (delivery.convention !== convention) return;
    const payload = delivery.payload && typeof delivery.payload === 'object' ? (delivery.payload as Record<string, unknown>) : {};
    const params: Record<string, string> = {};
    for (const key of advertised) {
      const value = textOf(payload[key]);
      if (value !== null && value.length <= maxLength) params[key] = value.trim();
    }
    handler({ params, sender: delivery.sender });
  });
  return () => subscription.close();
}

/** `a,b , c` → ['a', 'b', 'c'] (comma-joined list params). */
export function listParam(value: string | undefined): string[] {
  return (value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
}
