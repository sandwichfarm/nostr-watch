/**
 * Pure state model for the opt-in relay audit. The worker emits AuditMessage
 * events; `reduceAudit` folds them into an AuditState the island renders.
 * Kept DOM-free so it is unit-testable without a worker.
 */

export type AuditStatus = 'idle' | 'running' | 'completed' | 'cancelled' | 'error'
export type TestOutcome = 'pass' | 'fail' | 'skip'

export interface AuditTest {
  key: string
  outcome: TestOutcome
  message?: string
}

export interface AuditSuite {
  key: string
  state: 'running' | 'done'
  tests: AuditTest[]
}

export interface AuditState {
  status: AuditStatus
  suites: AuditSuite[]
  log: string[]
  error?: string
  startedAt?: number
  finishedAt?: number
}

export type AuditMessage =
  | { type: 'suite:start'; suite: string }
  | { type: 'suite:finish'; suite: string; result: unknown }
  | { type: 'test:start'; suite: string; test?: string }
  | { type: 'test:finish'; suite: string; result: unknown }
  | { type: 'done' }
  | { type: 'error'; message: string }

export const LOG_LIMIT = 500

export function initialAudit(): AuditState {
  return { status: 'idle', suites: [], log: [] }
}

/** Only ws(s) URLs with a host, no credentials; the auditor opens sockets to it. */
export function isAuditableRelayUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 2048) return false
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  return (u.protocol === 'wss:' || u.protocol === 'ws:') && !!u.hostname && !u.username && !u.password
}

/** Normalise whatever the auditor reports for a test into pass/fail/skip. */
export function toOutcome(result: unknown): AuditTest {
  const r = (result && typeof result === 'object' ? result : {}) as Record<string, unknown>
  const key = String(r.key ?? r.name ?? r.test ?? 'test')
  const message = typeof r.message === 'string' ? r.message.slice(0, 500) : undefined
  let outcome: TestOutcome = 'skip'
  if (r.skipped === true || r.status === 'skip' || r.status === 'skipped') outcome = 'skip'
  else if (r.pass === true || r.passed === true || r.status === 'pass' || r.status === 'passed')
    outcome = 'pass'
  else if (r.pass === false || r.passed === false || r.status === 'fail' || r.status === 'failed')
    outcome = 'fail'
  return message === undefined ? { key, outcome } : { key, outcome, message }
}

function withLog(state: AuditState, line: string): string[] {
  const log = [...state.log, line]
  return log.length > LOG_LIMIT ? log.slice(log.length - LOG_LIMIT) : log
}

function suiteOf(state: AuditState, key: string): [AuditSuite[], AuditSuite] {
  const existing = state.suites.find((s) => s.key === key)
  if (existing) return [state.suites, existing]
  const created: AuditSuite = { key, state: 'running', tests: [] }
  return [[...state.suites, created], created]
}

export function startAudit(state: AuditState, now = Date.now()): AuditState {
  if (state.status === 'running') return state
  return { status: 'running', suites: [], log: ['audit started'], startedAt: now }
}

export function cancelAudit(state: AuditState, now = Date.now()): AuditState {
  if (state.status !== 'running') return state
  return { ...state, status: 'cancelled', finishedAt: now, log: withLog(state, 'audit cancelled') }
}

export function reduceAudit(state: AuditState, msg: AuditMessage, now = Date.now()): AuditState {
  if (state.status !== 'running') return state
  switch (msg.type) {
    case 'suite:start': {
      const [suites] = suiteOf(state, msg.suite)
      return { ...state, suites, log: withLog(state, `suite ${msg.suite} started`) }
    }
    case 'test:start':
      return { ...state, log: withLog(state, `test ${msg.suite}/${msg.test ?? '?'} started`) }
    case 'test:finish': {
      const [suites, suite] = suiteOf(state, msg.suite)
      const test = toOutcome(msg.result)
      const next = suites.map((s) => (s === suite ? { ...s, tests: [...s.tests, test] } : s))
      return { ...state, suites: next, log: withLog(state, `test ${msg.suite}/${test.key}: ${test.outcome}`) }
    }
    case 'suite:finish': {
      const [suites, suite] = suiteOf(state, msg.suite)
      const next = suites.map((s) => (s === suite ? { ...s, state: 'done' as const } : s))
      return { ...state, suites: next, log: withLog(state, `suite ${msg.suite} finished`) }
    }
    case 'done':
      return { ...state, status: 'completed', finishedAt: now, log: withLog(state, 'audit completed') }
    case 'error':
      return {
        ...state,
        status: 'error',
        error: msg.message.slice(0, 500),
        finishedAt: now,
        log: withLog(state, `error: ${msg.message.slice(0, 200)}`),
      }
  }
}

export function summarize(state: AuditState): Record<TestOutcome, number> {
  const out: Record<TestOutcome, number> = { pass: 0, fail: 0, skip: 0 }
  for (const s of state.suites) for (const t of s.tests) out[t.outcome]++
  return out
}
