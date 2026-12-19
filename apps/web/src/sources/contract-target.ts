export type ContractTarget = 'fixtures' | 'local' | 'production'

/**
 * M5.11: which backend the shared contract suite runs against. `fixtures` (recorded from a local
 * rstate) is the CI default; `local` and `production` are explicit opt-ins.
 */
export function contractTarget(env: Record<string, string | undefined>): ContractTarget {
  const v = (env.NW_CONTRACT_TARGET ?? 'fixtures').toLowerCase()
  if (v === 'fixtures' || v === 'local' || v === 'production') return v
  throw new Error(`NW_CONTRACT_TARGET must be fixtures|local|production, got "${v}"`)
}

export function targetEndpoints(target: ContractTarget, env: Record<string, string | undefined>) {
  if (target === 'fixtures') return null
  return {
    rest:
      env.NW_SOURCES__REST__BASE ??
      (target === 'local' ? 'http://127.0.0.1:3000' : 'https://api.nostr.watch/v2'),
    cvmPubkey: env.NW_SOURCES__CVM__PUBKEY,
    cvmRelays: (env.NW_SOURCES__CVM__RELAYS ?? '').split(',').filter(Boolean),
  }
}
