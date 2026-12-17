import type { Capability, SourceId } from './contract.ts'

/** The capability matrix from architecture/data-sources.md. */
export const CAPABILITIES: Record<SourceId, readonly Capability[]> = {
  snapshot: ['relays.list', 'relay.state', 'monitors.list'],
  nip66: ['relays.list', 'relay.state', 'monitors.list'],
  rest: ['relays.list', 'relay.state', 'monitors.list'],
  cvm: ['relays.list', 'relay.state', 'monitors.list'],
}

/** Sources that share a backend fail together (rest + cvm are both rstate). */
export const CORRELATED_GROUPS: readonly (readonly SourceId[])[] = [['rest', 'cvm']]

export const supports = (id: SourceId, cap: Capability) => CAPABILITIES[id].includes(cap)
