/**
 * Relay network names
 *
 * A network name is an open string: monitors publish whatever the `n` tag says, and new
 * networks appear without this service being redeployed. The list below is only a set of
 * well-known values to suggest in schemas and docs — it is never used to reject a value.
 */

export const SUGGESTED_NETWORKS = ['clearnet', 'tor', 'i2p', 'fips', 'loki', 'hybrid'] as const

export type SuggestedNetwork = (typeof SUGGESTED_NETWORKS)[number]

/** Any network name; the suggested ones are kept for editor completion. */
export type Network = SuggestedNetwork | (string & {})

const NETWORK_PATTERN = /^[a-z0-9][a-z0-9.-]{0,31}$/

/**
 * Normalize a network name to its canonical form (trimmed, lowercase).
 * Returns undefined when the value is not a plausible network name.
 */
export function normalizeNetwork(value: unknown): Network | undefined {
  if (typeof value !== 'string') return undefined
  const network = value.trim().toLowerCase()
  return NETWORK_PATTERN.test(network) ? network : undefined
}

/** JSON Schema fragment for a network name: an open string with suggested values. */
export function networkSchema(description: string) {
  return {
    type: 'string' as const,
    description: `${description}. Any network name is accepted; common values: ${SUGGESTED_NETWORKS.join(', ')}`,
    examples: [...SUGGESTED_NETWORKS],
  }
}
