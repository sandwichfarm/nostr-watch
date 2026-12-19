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

/**
 * The auditor's suites and their tests, by NIP (libraries/auditor/src/nips/Nip*\/tests, in their index order),
 * so the page can list what a run will do before anything runs.
 */
export const AUDIT_SUITES: Record<number, readonly string[]> = {
  // in run order (mockups js/pages/relay-audit.js), names as libraries/auditor/src/nips/*/tests has them
  1: [
    'EventValidation',
    'EventPersistence',
    'FilterIds',
    'FilterAuthor',
    'FilterKinds',
    'FilterTags',
    'FilterRange',
    'FilterInclusiveRange',
    'FilterLimit',
    'FilterLimitOrder',
    'FilterMulti',
    'FilterEmptyLists',
    'FilterUnknownKeys',
    'FilterSemantics',
    'ReplaceableEvents',
    'EphemeralEvents',
    'AddressableEvents',
    'SubscriptionLifecycle',
    'SubscriptionIsolation',
    'LimitLive',
    'OkMessagePrefixes',
    'ClosedMessagePrefixes',
    'ChildPath',
  ],
  2: ['ContactList'],
  9: ['DeleteByETag', 'DeleteByATag', 'DeletionEventPersists', 'RejectCrossAuthorDeletion'],
  11: ['ValidateSchema', 'EnforceMaxMessageLength', 'EnforceMaxSubscriptions', 'EnforceCreatedAtBounds'],
  13: ['AcceptSufficientPow', 'RejectInsufficientPow'],
  22: ['Comments'],
  40: ['RejectExpiredOnIngest', 'ExpiredNotServed'],
  42: [
    'DetectChallenge',
    'CompleteHandshake',
    'RejectWrongChallenge',
    'RejectWrongRelay',
    'RejectStaleTimestamp',
    'RequireAuthClosed',
  ],
  45: ['CountResponse'],
  50: ['SameCaseSearch', 'InvertedCaseSearch'],
  70: ['RejectUnauthenticated', 'AcceptAuthenticated'],
  77: ['NegOpen'],
}

/** "NIP-01" for 1; the NIP number of an auditor suite key ("Nip01" → 1), or null. */
export const nipLabel = (n: number): string => `NIP-${String(n).padStart(2, '0')}`
export function suiteNip(key: string): number | null {
  const m = /(\d{1,4})/.exec(key)
  return m ? Number(m[1]) : null
}

/** The suites a run covers: NIP-01 and NIP-11 always, the others when the relay says it supports them. */
export const plannedSuites = (nips: readonly number[]): number[] =>
  Object.keys(AUDIT_SUITES)
    .map(Number)
    .filter((n) => n === 1 || n === 11 || nips.includes(n))

export type TestRow = { name: string; state: TestOutcome | 'now' | 'wait'; message?: string }
export type SuiteView = { nip: number; state: 'waiting' | 'running' | 'done'; tests: TestRow[] }

/** The planned suites with whatever the run has reported so far (tests the catalogue lacks are appended). */
export function suiteViews(nips: readonly number[], state: AuditState): SuiteView[] {
  const planned = plannedSuites(nips)
  const extra = state.suites
    .map((s) => suiteNip(s.key))
    .filter((n): n is number => n != null && !planned.includes(n))
  return [...planned, ...extra].map((nip) => {
    const ran = state.suites.find((s) => suiteNip(s.key) === nip)
    const got = new Map((ran?.tests ?? []).map((t) => [t.key, t]))
    const names = [
      ...(AUDIT_SUITES[nip] ?? []),
      ...[...got.keys()].filter((k) => !AUDIT_SUITES[nip]?.includes(k)),
    ]
    let current = ran?.state === 'running' && state.status === 'running'
    const tests: TestRow[] = names.map((name) => {
      const t = got.get(name)
      if (t) return t.message ? { name, state: t.outcome, message: t.message } : { name, state: t.outcome }
      if (current) {
        current = false
        return { name, state: 'now' }
      }
      return { name, state: 'wait' }
    })
    const st = !ran ? 'waiting' : ran.state === 'done' ? 'done' : 'running'
    return { nip, state: st, tests }
  })
}
