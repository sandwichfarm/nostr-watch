import type { Capability, SourceId } from './contract.ts'

/** The capability matrix from architecture/data-sources.md. */
export const CAPABILITIES: Record<SourceId, readonly Capability[]> = {
  snapshot: ['relays.list', 'relay.state', 'monitors.list', 'relay.history'],
  nip66: ['relays.list', 'relay.state', 'monitors.list', 'relay.history'],
  rest: ['relays.list', 'relay.state', 'monitors.list'],
  cvm: ['relays.list', 'relay.state', 'monitors.list'],
}

/** Sources that share a backend fail together (rest + cvm are both rstate). */
export const CORRELATED_GROUPS: readonly (readonly SourceId[])[] = [['rest', 'cvm']]

export const supports = (id: SourceId, cap: Capability) => CAPABILITIES[id].includes(cap)

/**
 * Capabilities a source's backend does not offer (yet), with the label shown wherever the chain is explained. They
 * are listed in the chain as skipped slots and never probed: rstate defines no history routes or CVM tools.
 */
export const NOT_OFFERED: Partial<Record<SourceId, Partial<Record<Capability, string>>>> = {
  rest: { 'relay.history': 'not offered by rstate' },
  cvm: { 'relay.history': 'not offered by rstate' },
}
