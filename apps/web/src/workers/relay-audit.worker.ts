/// <reference lib="webworker" />
/**
 * Relay audit worker. Runs the @nostrwatch/auditor web build off the main
 * thread. Nothing runs until the page posts `{ type: 'start' }`, which only
 * happens after an explicit user click (see islands/relay/Audit.svelte).
 *
 * Protocol (main → worker): { type: 'start', url, suites: number[] } | { type: 'cancel' }
 * Protocol (worker → main): AuditMessage (see islands/relay/audit-model.ts)
 */
import { Auditor } from '@nostrwatch/auditor'
import {
  isAuditableRelayUrl,
  suiteKey,
  toTest,
  UNFINISHED,
  type AuditMessage,
} from '../islands/relay/audit-model'

type InMsg = { type: 'start'; url: string; suites: number[] } | { type: 'cancel' }

const CONNECT_MS = 10_000
const ctx = self as unknown as DedicatedWorkerGlobalScope
let cancelled = false

function post(msg: AuditMessage): void {
  if (!cancelled) ctx.postMessage(msg)
}

/** One connection before the run: a relay that can't be reached is one answer, not a failure of every test. */
function reachable(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    let ws: WebSocket
    try {
      ws = new WebSocket(url)
    } catch {
      return resolve(false)
    }
    const end = (ok: boolean) => {
      clearTimeout(timer)
      ws.onopen = ws.onerror = ws.onclose = null
      ws.close()
      resolve(ok)
    }
    const timer = setTimeout(() => end(false), CONNECT_MS)
    ws.onopen = () => end(true)
    ws.onerror = ws.onclose = () => end(false)
  })
}

ctx.onmessage = async (e: MessageEvent<InMsg>) => {
  const msg = e.data
  if (msg.type === 'cancel') {
    cancelled = true
    ctx.close()
    return
  }
  if (msg.type !== 'start' || !isAuditableRelayUrl(msg.url)) {
    post({ type: 'error', message: 'invalid relay url' })
    return
  }
  if (!(await reachable(msg.url))) return post({ type: 'unreachable' })
  try {
    const audit = new Auditor({ nips: new Set(msg.suites.map(suiteKey)), options: {} })
    // A test that throws in a socket handler would end the whole run. It ends only itself: the auditor concludes it on
    // abort, and it counts as unfinished, because the fault says nothing about the relay.
    let threw = false
    const contain = (ev: Event) => {
      ev.preventDefault()
      threw = true
      audit.abort()
    }
    ctx.addEventListener('error', contain)
    ctx.addEventListener('unhandledrejection', contain)
    audit.on('auditor.suite:start', (suite: string) => post({ type: 'suite:start', suite }))
    audit.on('auditor.suite:finish', (suite: string, result?: { reason?: string }) =>
      post({ type: 'suite:finish', suite, reason: String(result?.reason ?? '').slice(0, 500) }),
    )
    audit.on('auditor.suite.test:start', (suite: string, test: string) => {
      threw = false
      post({ type: 'test:start', suite, test })
    })
    audit.on('auditor.suite.test:finish', (suite: string, raw: unknown) => {
      const result = toTest(raw)
      post({
        type: 'test:finish',
        suite,
        result: threw ? { ...result, outcome: 'skip', why: UNFINISHED } : result,
      })
    })
    await audit.test(msg.url)
    post({ type: 'done' })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
