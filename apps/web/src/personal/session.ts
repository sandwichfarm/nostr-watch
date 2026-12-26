import { writable } from 'svelte/store'
import type { SigportState } from '@sigport/core'
import type { Event } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { getRuntime } from '../runtime/store.ts'
import { localMonitor } from '../local/monitor.ts'
import { probeTarget } from '../local/targets.ts'
import { FOLLOW_KINDS, NetworkIndex, OWNER_KINDS, verified, type Network } from './network.ts'
import { BLOCKED, RELAYS, SET, deletion, listTemplate, listUrls, unlock, type List } from './lists.ts'
import { requestEvents } from './transport.ts'

export type Account = NonNullable<SigportState['active']>
export type PersonalState = {
  network: Network | null
  syncing: boolean
  ready: boolean
  saving: boolean
  readOnly: boolean
  error: string
  refreshed: number
}
const empty = (): PersonalState => ({
  network: null,
  syncing: false,
  ready: false,
  saving: false,
  readOnly: false,
  error: '',
  refreshed: 0,
})

const canonical = (values: string[]) => [...new Set(values.flatMap((url) => probeTarget(url) ?? []))]
const now = () => Math.floor(Date.now() / 1000)
const PERIOD = 5 * 60_000

/** One short-lived session for the active account. Never put signer objects in UI state. */
export class PersonalSession {
  private state = empty()
  private store = writable(this.state)
  readonly subscribe = this.store.subscribe
  private account?: Account
  private index?: NetworkIndex
  private abort = new AbortController()
  private timer?: ReturnType<typeof setInterval>
  private indexes: string[] = []
  private updated = new Map<string, number>()

  constructor(
    private runtime = getRuntime,
    private monitor = localMonitor,
  ) {}

  private show(change: Partial<PersonalState>) {
    this.state = { ...this.state, ...change }
    this.store.set(this.state)
  }

  activate(account: Account | null, indexers: string[]) {
    if (account === this.account) return
    clearInterval(this.timer)
    this.abort.abort()
    this.abort = new AbortController()
    this.account = account ?? undefined
    this.updated.clear()
    this.indexes = canonical(indexers).slice(0, 6)
    this.index = account ? new NetworkIndex(account.pubkey) : undefined
    this.show({ ...empty(), network: this.index?.view() ?? null, readOnly: account?.type === 'readonly' })
    this.monitor.setNetwork(account?.pubkey ?? '', [], new Set(), !!account)
    if (!account) return
    void this.refresh()
    this.timer = setInterval(() => {
      if (!document.hidden) void this.refresh()
    }, PERIOD)
  }

  private update(index: NetworkIndex, change: Partial<PersonalState> = {}) {
    if (this.index !== index) return
    const network = index.view()
    this.show({ network, ...change })
    this.monitor.setNetwork(
      index.owner,
      network.relays.map((r) => r.url),
      network.blocked,
      false,
      listUrls(network.lists),
    )
  }

  private destinations(network: Network) {
    const write = network.lists.find((l) => l.kind === RELAYS)!.entries.filter((e) => e.access !== 'read')
    return canonical([...this.indexes, ...write.map((e) => e.url)])
      .filter((url) => !network.blocked.has(url))
      .slice(0, 12)
  }

  private query(index: NetworkIndex, relays: string[], filters: Filter[]) {
    return requestEvents(this.runtime().pool, relays, filters, this.abort.signal, (e) => index.ingest(e))
  }

  async refresh() {
    const index = this.index
    if (!index || this.state.syncing || this.state.saving) return
    const pk = index.owner
    const signal = this.abort.signal
    this.show({ syncing: true, error: '' })
    const filters: Filter[] = [
      { authors: [pk], kinds: OWNER_KINDS },
      { authors: [pk], kinds: [5], '#k': [String(SET)], limit: 500 },
    ]
    try {
      const relays = this.destinations(index.view())
      let ok = await this.query(index, relays, filters)
      if (signal.aborted) return
      // A NIP-65 record may point to additional outboxes where the owner keeps lists.
      const extra = this.destinations(index.view()).filter((r) => !relays.includes(r))
      if (extra.length) {
        ok = (await this.query(index, extra, filters)) || ok
        if (signal.aborted) return
      }
      this.update(index, {
        ready: ok,
        error: ok ? '' : 'no index relay answered. retry before editing your lists.',
      })
      const network = this.state.network!
      index.keepFollows(network.follows)
      const following = new Set(network.follows)
      for (const key of this.updated.keys()) if (!following.has(key)) this.updated.delete(key)
      const sources = this.indexes.filter((url) => !network.blocked.has(url))
      const queue: Filter[] = []
      // Backfill new follows. Subsequent passes only ask for changes, with overlap for clock skew.
      for (const fresh of [true, false]) {
        const keys = network.follows.filter((key) => this.updated.has(key) !== fresh)
        for (let i = 0; i < keys.length; i += 80) {
          const authors = keys.slice(i, i + 80)
          const since = fresh ? undefined : Math.min(...authors.map((key) => this.updated.get(key)!)) - 300
          queue.push({ authors, kinds: FOLLOW_KINDS, ...(since ? { since } : {}) })
        }
      }
      let done = 0
      const fetchBatch = async () => {
        while (queue.length && !signal.aborted) {
          const f = queue.shift()!
          const started = now()
          const answered = await this.query(index, sources, [f])
          if (signal.aborted) return
          if (answered) for (const key of f.authors!) this.updated.set(key, started)
          if (++done % 4 === 0) this.update(index)
        }
      }
      await Promise.all([fetchBatch(), fetchBatch(), fetchBatch()])
      if (!signal.aborted)
        this.update(index, { syncing: false, refreshed: ok ? Date.now() : this.state.refreshed })
    } catch {
      if (!signal.aborted) this.update(index, { syncing: false, error: 'network refresh failed. try again.' })
    }
  }

  async openPrivate(list: List) {
    const account = this.account
    if (!account) throw new Error('sign in first')
    const result = await unlock(list, account.pubkey, account.nip44)
    if (this.account !== account) throw new Error('account changed')
    return result
  }

  /** Sign a template and accept the result only if it is exactly what was asked for. */
  private async sign(
    account: Account,
    template: { kind: number; created_at: number; content: string; tags: string[][] },
    active: () => void,
  ): Promise<Event> {
    // Some signers populate pubkey, id and sig in place. Compare their result with a separate copy.
    const { id, sig, pubkey, kind, created_at, content, tags } = await account.signEvent(
      JSON.parse(JSON.stringify(template)),
    )
    const signed: Event = { id, sig, pubkey, kind, created_at, content, tags }
    active()
    if (
      !verified(signed, new Set([account.pubkey]), [template.kind]) ||
      signed.created_at !== template.created_at ||
      signed.content !== template.content ||
      JSON.stringify(signed.tags) !== JSON.stringify(template.tags)
    )
      throw new Error('signer returned an unexpected event')
    return signed
  }

  /**
   * Add one person to the contact list. A contact list is replaced whole, so this only ever appends to the newest
   * copy it has just re-read, and refuses when it cannot find one: a guess would erase everyone already followed.
   */
  async follow(target: string): Promise<number> {
    const account = this.account
    const index = this.index
    if (!index || !account || account.type === 'readonly') throw new Error('sign in with a signer to follow')
    if (!/^[0-9a-f]{64}$/.test(target) || target === account.pubkey) throw new Error('nothing to follow')
    if (!this.state.ready || this.state.saving) throw new Error('wait for your account to sync')
    this.show({ saving: true })
    const signal = this.abort.signal
    const pk = account.pubkey
    const active = () => {
      if (signal.aborted) throw new Error('account changed')
    }
    try {
      const destinations = this.destinations(index.view())
      if (!(await this.query(index, destinations, [{ authors: [pk], kinds: [3] }])))
        throw new Error('could not confirm your follow list. retry when a relay responds.')
      active()
      const current = index.events().find((e) => e.kind === 3)
      if (!current)
        throw new Error('your follow list was not found on your relays. follow from your nostr app instead.')
      if (current.tags.some((t) => t[0] === 'p' && t[1] === target)) return 0
      const template = {
        kind: 3,
        created_at: Math.max(now(), current.created_at + 1),
        content: current.content,
        tags: [...current.tags.map((t) => [...t]), ['p', target]],
      }
      const signed = await this.sign(account, template, active)
      if (!destinations.length) throw new Error('no available publishing relays')
      const responses = await this.runtime().pool.publish(destinations, signed, { retries: 0, timeout: 8000 })
      active()
      const count = responses.filter((r) => r.ok).length
      if (!count) throw new Error('no relay accepted the change. you are not following yet.')
      index.ingest(signed)
      return count
    } finally {
      // the re-read contact list is shown whether or not the follow went through
      if (!signal.aborted) this.update(index, { saving: false })
    }
  }

  async publish(list: List, remove = false): Promise<number> {
    const account = this.account
    const index = this.index
    if (!index || !account || account.type === 'readonly') throw new Error('sign in with a signer to publish')
    if (!this.state.ready || this.state.saving) throw new Error('wait for your relay lists to sync')
    this.show({ saving: true })
    const signal = this.abort.signal
    const pk = account.pubkey
    const active = () => {
      if (signal.aborted) throw new Error('account changed')
    }
    try {
      // Re-read this coordinate before signing, including deletions from another client.
      const filters: Filter[] = [
        { authors: [pk], kinds: [list.kind], ...(list.kind === SET ? { '#d': [list.identifier] } : {}) },
      ]
      if (list.kind === SET) filters.push({ authors: [pk], kinds: [5], '#k': [String(SET)], limit: 500 })
      const destinations = this.destinations(index.view())
      if (!(await this.query(index, destinations, filters)))
        throw new Error('could not confirm the latest version. retry when a relay responds.')
      active()
      const current = index.view().lists.find((item) => item.key === list.key)
      if (current?.event?.id !== list.event?.id) {
        this.update(index)
        throw new Error('this list changed elsewhere. reopen it to review the new version.')
      }
      const created = Math.max(
        now(),
        (list.event?.created_at ?? 0) + 1,
        list.kind === SET ? index.deletedAt(list.identifier) + 1 : 0,
      )
      const template = remove
        ? deletion(list, pk, created)
        : await listTemplate(list, pk, created, account.nip44)
      active()
      const signed = await this.sign(account, template, active)
      const blocked = list.kind === BLOCKED ? new Set(list.entries.map((e) => e.url)) : index.view().blocked
      const extra =
        list.kind === RELAYS ? list.entries.filter((e) => e.access !== 'read').map((e) => e.url) : []
      const targets = canonical([...destinations, ...extra])
        .filter((url) => !blocked.has(url))
        .slice(0, 16)
      if (!targets.length) throw new Error('no available publishing relays')
      const responses = await this.runtime().pool.publish(targets, signed, { retries: 0, timeout: 8000 })
      active()
      const count = responses.filter((r) => r.ok).length
      if (!count) throw new Error('no relay accepted the change. your draft is still here.')
      index.ingest(signed)
      this.update(index)
      return count
    } finally {
      if (!signal.aborted) this.show({ saving: false })
    }
  }
}

export const personal = new PersonalSession()
