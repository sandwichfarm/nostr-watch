// Reads a NIP-34 repository's newest state event (kind 30618) from the relays that carry it. Relays may return
// anything, so an event counts only when it is the maintainer's, for this repository, and its signature holds.
import { verifyEvent, type NostrEvent } from 'applesauce-core/helpers/event'
import { NGIT_STATE, supersedes } from '../domain/ngit-state.ts'
import type { NgitSource } from '../domain/software-git.ts'
import { queryRelays, type RequestPool } from './relay-query.ts'

/** The event's own fields only: a passed check is cached on the object, and a relay's or a store's copy may carry one. */
const verified = (e: NostrEvent): NostrEvent | null => {
  try {
    const { id, pubkey, created_at, kind, tags, content, sig } = e
    const clean = { id, pubkey, created_at, kind, tags: tags.map((t) => [...t]), content, sig }
    return verifyEvent(clean) ? clean : null
  } catch {
    return null
  }
}

/** The newest valid state the relays hold, or null. Never throws. */
export async function readNgitState(
  pool: RequestPool,
  src: Pick<NgitSource, 'pubkey' | 'identifier' | 'relays'>,
  signal?: AbortSignal,
  timeout?: number,
): Promise<NostrEvent | null> {
  let newest: NostrEvent | null = null
  await queryRelays(
    pool,
    src.relays,
    [{ kinds: [NGIT_STATE], authors: [src.pubkey], '#d': [src.identifier] }],
    (e) => {
      if (e.kind !== NGIT_STATE || e.pubkey !== src.pubkey) return
      if (!Array.isArray(e.tags) || e.tags.find((t) => t?.[0] === 'd')?.[1] !== src.identifier) return
      if (newest && !supersedes(e, newest)) return
      newest = verified(e) ?? newest
    },
    signal,
    timeout,
  )
  return signal?.aborted ? null : newest
}
