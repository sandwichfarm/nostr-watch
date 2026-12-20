/** The three suites and the addresses every page shares. Plain data, also read by the theme. */
export const ORIGIN = 'https://docs.nostr.watch'
export const REPO = 'https://github.com/sandwichfarm/nostr-watch'
export const APP = 'https://nostr.watch/'

export type SuiteId = 'guide' | 'dev' | 'protocol'

export const SUITES: Record<SuiteId, { title: string; badge: string; label: string; short: string; search: string; audience: string; description: string; about: string }> = {
  guide: {
    title: 'nostr.watch guide',
    badge: 'guide',
    label: 'Guide',
    short: 'guide',
    search: 'Search the guide',
    audience: 'People who use a Nostr app',
    description: 'Short guides to finding, checking and choosing Nostr relays with nostr.watch, for people who use a Nostr app.',
    about: 'For people who use a Nostr app. Pick relays, check them and fix missing posts.',
  },
  dev: {
    title: 'nostr.watch developers',
    badge: '</> developers',
    label: 'Developers',
    short: '</>',
    search: 'Search developer docs',
    audience: 'Software developers',
    description: 'Read relay data from NIP-66 monitors in your app, call the nostr.watch API, or use the relay toolbox.',
    about: 'Read monitor reports with applesauce, call the API, or use the relay toolbox.',
  },
  protocol: {
    title: 'NIP-66 protocol',
    badge: 'protocol · nip-66',
    label: 'Protocol',
    short: 'protocol',
    search: 'Search the protocol',
    audience: 'Nostr protocol implementers',
    description: 'Every NIP-66 kind and tag, with what the NIP says, what monitors publish and what nostr.watch adds.',
    about: 'Every kind and tag, with what the NIP says and what monitors publish.',
  },
}

/**
 * Pages that cover the same topic in each suite (docs/strategy linking table). The header switch
 * goes to the matching page when there is one, and to the suite home otherwise.
 */
export const COUNTERPARTS: Partial<Record<SuiteId, string>>[] = [
  { guide: 'how-relays-are-checked', dev: 'data/freshness', protocol: 'concepts/liveness' },
  { guide: 'how-relays-are-checked', dev: 'data/combine-monitors', protocol: 'concepts/combining-reports' },
  { guide: 'monitors', dev: 'run/monitor', protocol: 'concepts/monitors-reports-consumers' },
  { guide: 'tor-relays', dev: 'run/networks', protocol: 'reference/networks-urls' },
  { guide: 'i2p-fips-relays', dev: 'run/networks', protocol: 'reference/networks-urls' },
  { guide: 'paid-private-relays', dev: 'data/suggest-relays', protocol: 'reference/tags' },
  { guide: 'test-relays', dev: 'toolbox/check-a-relay', protocol: 'reference/30166' },
  { guide: 'relay-down', dev: 'history/relay-chronicle', protocol: 'extensions/1066' },
  { dev: 'data/read-reports', protocol: 'reference/30166' },
]
