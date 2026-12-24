// The suite: every nostr.watch napplet, the archetype it answers to, and the
// napplets it links to (NAP-INTENT). This is the one place the link graph is
// written. kit/scripts/build.ts sorts it so a napplet is built after every
// napplet it links to, and refuses a cycle: navigation is unidirectional.
//
// A link is `intent.open('napplet:<archetype>/open?…')` with a handler hint
// naming the target's address, `35129:<publisher>:<name>` (NAP-INTENT,
// IntentHandlerHint). The shell still decides who handles it.

/** The nostr.watch napplet publisher (bunker): npub1nwatch3k99ak7lg4m5smjrhctvh3ewqwzhphlnqv0akqtt8aqqvssjjdsq */
export const PUBLISHER_NPUB = 'npub1nwatch3k99ak7lg4m5smjrhctvh3ewqwzhphlnqv0akqtt8aqqvssjjdsq';
export const PUBLISHER = '9bbabc5e36297b6f7d15dd21b90ef85b2f1cb80e15c37fcc0c7f6c05acfd0019';

/** Where the napplets' manifests are published, and so where a shell may look for a hinted one. */
export const MANIFEST_RELAYS = ['wss://relay.nostr.watch', 'wss://relay.napplet.soy', 'wss://relay.damus.io', 'wss://nos.lol'];

export type NappletName =
  | 'relay' | 'relay-list' | 'relay-software' | 'relay-isp' | 'relay-geo'
  | 'relay-latency' | 'nip-adoption' | 'relay-hosting' | 'relay-policy' | 'relay-churn'
  | 'report-globe' | 'monitor-globe' | 'monitor-map' | 'monitor' | 'monitor-consensus' | 'monitor-list' | 'network-pulse' | 'network-viz';

export interface Entry {
  /** The archetype (`z`) it answers to; it accepts `napplet:<archetype>/open`. */
  archetype: string;
  /** Parameter names its `open` intent advertises (`i` tag), in order. */
  params: string[];
  /** Napplets it links to. */
  links: NappletName[];
}

export const REGISTRY: Record<NappletName, Entry> = {
  relay: { archetype: 'relay', params: ['url'], links: [] },
  'relay-list': { archetype: 'relay-list', params: ['network', 'software', 'isp', 'country', 'nip', 'monitor', 'requires'], links: ['relay'] },
  'relay-software': { archetype: 'relay-software', params: ['network'], links: ['relay-list'] },
  'relay-isp': { archetype: 'relay-isp', params: ['network', 'country'], links: ['relay-list'] },
  'relay-geo': { archetype: 'relay-geo', params: ['network'], links: ['relay-list'] },
  'relay-latency': { archetype: 'relay-latency', params: ['network', 'monitor'], links: ['relay-list'] },
  'nip-adoption': { archetype: 'nip-adoption', params: ['network'], links: ['relay-list'] },
  'relay-hosting': { archetype: 'relay-hosting', params: ['network'], links: ['relay-list'] },
  'relay-policy': { archetype: 'relay-policy', params: ['network'], links: ['relay-list'] },
  'relay-churn': { archetype: 'relay-churn', params: ['network'], links: ['relay'] },
  'report-globe': { archetype: 'report-globe', params: ['monitors'], links: ['relay'] },
  'monitor-globe': { archetype: 'monitor-globe', params: ['monitor', 'monitors', 'relay', 'layer', 'mode', 'cycle', 'projection', 'animation', 'zoom', 'relays-list'], links: ['relay'] },
  // deprecated: monitor-globe with `projection: flat`
  'monitor-map': { archetype: 'monitor-map', params: ['monitor'], links: ['relay'] },
  monitor: { archetype: 'monitor', params: ['pubkey'], links: ['relay', 'relay-list', 'report-globe', 'monitor-globe'] },
  'monitor-consensus': { archetype: 'monitor-consensus', params: ['network'], links: ['monitor', 'relay'] },
  'monitor-list': { archetype: 'monitor-list', params: ['network'], links: ['monitor', 'relay-list', 'report-globe', 'monitor-globe'] },
  'network-viz': { archetype: 'network-viz', params: [], links: [] },
  'network-pulse': {
    archetype: 'network-pulse',
    params: ['network'],
    links: [
      'relay-list', 'monitor-list', 'report-globe', 'monitor-globe', 'relay-latency', 'nip-adoption', 'relay-hosting',
      'relay-policy', 'monitor-consensus', 'relay-churn', 'relay-software', 'relay-isp', 'relay-geo',
    ],
  },
};

export const NAMES = Object.keys(REGISTRY) as NappletName[];

/** `35129:<publisher>:<name>`: the address a link hints at. */
export function addressOf(name: NappletName): string {
  return `35129:${PUBLISHER}:${name}`;
}

/**
 * Build order: each napplet after every napplet it links to, with its layer
 * (0 links to nothing; otherwise one more than the deepest napplet it links
 * to). Throws on a cycle or a link to an unknown napplet.
 */
export function buildOrder(registry: Record<string, { links: readonly string[] }> = REGISTRY): { name: string; layer: number }[] {
  const layer = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (name: string, path: string[]): number => {
    const known = layer.get(name);
    if (known !== undefined) return known;
    const entry = registry[name];
    if (!entry) throw new Error(`${path.at(-1)} links to ${name}, which is not a napplet`);
    if (visiting.has(name)) throw new Error(`navigation must be unidirectional: ${[...path, name].join(' → ')} is a cycle`);
    visiting.add(name);
    const depth = entry.links.length === 0 ? 0 : 1 + Math.max(...entry.links.map((link) => visit(link, [...path, name])));
    visiting.delete(name);
    layer.set(name, depth);
    return depth;
  };
  for (const name of Object.keys(registry).sort()) visit(name, []);
  return [...layer.entries()]
    .map(([name, depth]) => ({ name, layer: depth }))
    .sort((a, b) => a.layer - b.layer || a.name.localeCompare(b.name));
}
