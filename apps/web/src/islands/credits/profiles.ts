// The credited accounts' own kind 0, read when the modal opens: their picture and wherever they take payments today.
// Nothing about them is fixed here but the public key.
import { verifyEvent, type NostrEvent } from 'applesauce-core/helpers/event'
import type { Event } from 'nostr-tools/pure'
import { lightningAddress } from '../../domain/lightning-address.ts'
import { createProfileLookup } from '../../napplets/common.ts'
import { requestOnce } from '../../napplets/relay-req.ts'
import { person, type Person } from '../../personal/network.ts'

export type CreditProfile = { person: Person; address: string | null; answered: boolean }
export type CreditLookup = (pubkey: string) => Promise<CreditProfile>

function checked(event: NostrEvent): boolean {
  try {
    return verifyEvent(event)
  } catch {
    return false
  }
}

export function creditProfiles(relays: readonly string[], req = requestOnce): CreditLookup {
  const lookup = createProfileLookup({ relays: relays.slice(0, 8), req, verify: checked })
  return async (pubkey) => {
    const answer = await lookup(pubkey).catch(() => null)
    return {
      person: person(pubkey, answer?.result?.event as Event | undefined),
      address: lightningAddress(answer?.profile?.lud16),
      answered: !!answer?.ok,
    }
  }
}
