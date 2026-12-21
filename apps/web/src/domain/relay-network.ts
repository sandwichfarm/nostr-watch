/** The network from the URL, as relaymon's nocap parseRelayNetwork does (findings §2), for reports without `n`. */
export function networkOf(url: string): string {
  const host = url
    .replace(/^wss?:\/\//, '')
    .split(/[/:?]/)[0]!
    .toLowerCase()
    .replace(/\.$/, '')
  if (host.endsWith('.onion')) return 'tor'
  if (host.endsWith('.i2p')) return 'i2p'
  if (host.endsWith('.fips')) return 'fips'
  if (host.endsWith('.loki')) return 'loki'
  return 'clearnet'
}
