export const liveRelaysOf = (raw: string | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^wss:\/\/[^\s/]+\/?$/i.test(s))
    .slice(0, 8)

/** `data-cvm`: the server's pubkey, then its relays; undefined when the build has none or it is malformed. */
export function parseCvm(raw: string | undefined): { pubkey: string; relays: string[] } | undefined {
  const [pubkey = '', ...rest] = (raw ?? '').split(',')
  const relays = liveRelaysOf(rest.join(','))
  return /^[0-9a-f]{64}$/.test(pubkey) && relays.length ? { pubkey, relays } : undefined
}
