// Health of a NIP-66 subscription (sources/health-log.ts): watches each relay's passive message stream from the
// moment the REQ goes out. The relay group does not surface EOSE, so the first EOSE or EVENT a relay sends after
// that is its answer (the latency sample, "last ok"); a CLOSED or a socket error before it counts the relay out.
// When every relay has answered or failed, or after `timeoutMs`, one "subscription refreshed · k/n relays" event
// is logged. Every EVENT afterwards updates the source's "last event". Nothing here sends anything.
import { healthLog, type HealthLog } from './health-log.ts'

type Sub = { unsubscribe(): void }
type Stream<T> = { subscribe(fn: (v: T) => void): Sub }
export type WatchRelay = { message$: Stream<unknown>; error$?: Stream<unknown> }
export type WatchPool = { relay(url: string): WatchRelay }

const host = (u: string) => u.replace(/^wss?:\/\//, '').replace(/\/+$/, '')

export function watchNip66(
  pool: WatchPool,
  relays: readonly string[],
  log: HealthLog = healthLog(),
  { timeoutMs = 8000, clock = Date.now }: { timeoutMs?: number; clock?: () => number } = {},
): () => void {
  const total = relays.length
  if (!total) return () => {}
  const start = clock()
  const answered = new Set<string>()
  const failed = new Set<string>()
  const subs: Sub[] = []
  let done = false
  const finish = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    log.refreshed('nip66', answered.size, total)
  }
  const settled = (u: string) => answered.has(u) || failed.has(u)
  const check = () => answered.size + failed.size >= total && finish()
  const timer = setTimeout(finish, timeoutMs)
  for (const url of relays) {
    let r: WatchRelay
    try {
      r = pool.relay(url)
    } catch {
      failed.add(url)
      continue
    }
    subs.push(
      r.message$.subscribe((m) => {
        if (!Array.isArray(m)) return
        const type = m[0]
        if (type === 'EVENT') log.event('nip66')
        if (settled(url)) return
        if (type === 'EOSE' || type === 'EVENT') {
          answered.add(url)
          log.ok('nip66', clock() - start)
          check()
        } else if (type === 'CLOSED') {
          failed.add(url)
          log.fail('nip66', `${host(url)} closed the subscription`)
          check()
        }
      }),
    )
    if (r.error$) {
      let initial = true // a BehaviorSubject replays the last error, which predates this subscription
      subs.push(
        r.error$.subscribe((err) => {
          const first = initial
          initial = false
          if (first || !err || settled(url)) return
          failed.add(url)
          log.fail('nip66', `${host(url)}: connection failed`)
          check()
        }),
      )
      initial = false
    }
  }
  check()
  return () => {
    done = true
    clearTimeout(timer)
    subs.forEach((s) => s.unsubscribe())
  }
}
