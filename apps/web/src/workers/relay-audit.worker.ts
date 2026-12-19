/// <reference lib="webworker" />
/**
 * Relay audit worker. Runs the @nostrwatch/auditor web build off the main
 * thread. Nothing runs until the page posts `{ type: 'start' }`, which only
 * happens after an explicit user click (see islands/relay/Audit.svelte).
 *
 * Protocol (main → worker): { type: 'start', url, supportedNips? } | { type: 'cancel' }
 * Protocol (worker → main): AuditMessage (see islands/relay/audit-model.ts)
 */
import { Auditor } from '@nostrwatch/auditor'
import { isAuditableRelayUrl } from '../islands/relay/audit-model'

type StartMsg = { type: 'start'; url: string; supportedNips?: number[] }
type InMsg = StartMsg | { type: 'cancel' }

const ctx = self as unknown as DedicatedWorkerGlobalScope
let cancelled = false

function post(msg: unknown): void {
  if (!cancelled) ctx.postMessage(msg)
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
  try {
    const audit = new Auditor()
    if (msg.supportedNips && msg.supportedNips.length) audit.applySupportedNips(msg.supportedNips)
    else await audit.detectSupportedNips(msg.url)
    audit.on('auditor.suite:start', (suite: string) => post({ type: 'suite:start', suite }))
    audit.on('auditor.suite:finish', (suite: string, result: unknown) =>
      post({ type: 'suite:finish', suite, result: JSON.parse(JSON.stringify(result ?? null)) }),
    )
    audit.on('auditor.suite.test:start', (suite: string, test?: string) =>
      post({ type: 'test:start', suite, test }),
    )
    audit.on('auditor.suite.test:finish', (suite: string, result: unknown) =>
      post({ type: 'test:finish', suite, result: JSON.parse(JSON.stringify(result ?? null)) }),
    )
    await audit.test(msg.url)
    post({ type: 'done' })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
