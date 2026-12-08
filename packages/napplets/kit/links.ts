// Links between napplets (NAP-INTENT, merged, napplet/naps master @ 005a70f).
//
// A link opens `napplet:<archetype>/open?<params>` and recommends the
// nostr.watch napplet for it with a handler hint (`35129:<publisher>:<name>`).
// The shell decides: the user's default handler wins over the hint. A napplet
// may only link to what the registry says it links to, so navigation stays
// unidirectional; anything else throws here, before it reaches the shell.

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

export async function openNapplet(from: NappletName, to: NappletName, params: Params = {}): Promise<IntentResult> {
  if (!canLink(from, to)) throw new Error(`${from} does not link to ${to}: navigation is unidirectional (kit/registry.ts)`);
  if (!has('intent')) return { ok: false, error: 'no intent' };
  return intentOpen(uriOf(to, params), {
    handlerHint: { address: addressOf(to), relays: MANIFEST_RELAYS },
    behavior: { focus: true, reuse: true },
  });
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
  button.addEventListener('click', async (event) => {
    event.stopPropagation();
    const result = await openNapplet(from, to, params).catch((error: unknown) => ({ ok: false, error: String(error) }) as IntentResult);
    options.onResult?.(result);
  });
  return button;
}

export interface Opened {
  /** Advertised params that arrived, as text. */
  params: Record<string, string>;
  sender: string;
}

/**
 * Hear `napplet:<archetype>/open` for this napplet. The payload is checked
 * against the advertised params: unknown names are dropped, values must be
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
      const value = payload[key];
      if (typeof value === 'string' && value.length <= maxLength) params[key] = value.trim();
    }
    handler({ params, sender: delivery.sender });
  });
  return () => subscription.close();
}

/** `a,b , c` → ['a', 'b', 'c'] (comma-joined list params). */
export function listParam(value: string | undefined): string[] {
  return (value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
}
