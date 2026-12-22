/**
 * Pure state model for the opt-in relay audit. The worker turns what the auditor reports into AuditMessage events
 * (`toTest` trims and judges each result); `reduceAudit` folds them into the AuditState the island renders.
 * Kept DOM-free so it is unit-testable without a worker.
 */
import { AUDIT_CATALOG, type SuiteInfo } from './audit-catalog.ts'

export type AuditStatus = 'idle' | 'running' | 'completed' | 'cancelled' | 'error'
export type TestOutcome = 'pass' | 'fail' | 'skip'

export type AuditCheck = { outcome: TestOutcome; text: string }
export type AuditEvent = { id: string; kind: number | null; pubkey: string }
export interface AuditTest {
  key: string
  outcome: TestOutcome
  /** why it failed or was skipped, one line */
  why?: string
  checks: AuditCheck[]
  /** the filters sent, one JSON line each */
  filters: string[]
  events: AuditEvent[]
  /** how many events came back (`events` holds the first few) */
  returned: number
  notices: string[]
  ms?: number
}

export interface AuditSuite {
  nip: number
  state: 'waiting' | 'running' | 'done'
  tests: AuditTest[]
  /** why the suite ended without running all its tests */
  reason?: string
}

export interface AuditState {
  status: AuditStatus
  suites: AuditSuite[]
  /** the test being run */
  current: { nip: number; key: string; at: number } | null
  log: string[]
  error?: string
  /** the relay never answered, so no test ran */
  unreachable?: boolean
  /** the relay wants NIP-42 AUTH before anything else */
  auth?: boolean
  startedAt?: number
  finishedAt?: number
}

export type AuditMessage =
  | { type: 'suite:start'; suite: string }
  | { type: 'suite:finish'; suite: string; reason?: string }
  | { type: 'test:start'; suite: string; test: string }
  | { type: 'test:finish'; suite: string; result: AuditTest }
  | { type: 'done' }
  | { type: 'unreachable' }
  | { type: 'error'; message: string }

export const MARK = { pass: '✓', fail: '✕', skip: '–', now: '▸', wait: '·' } as const
export const LOG_LIMIT = 500
const EVENTS_SHOWN = 5
const TEXT = 500

export const initialAudit = (): AuditState => ({ status: 'idle', suites: [], current: null, log: [] })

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

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const texts = (v: unknown): string[] =>
  list(v).map((a) => String(rec(a).message ?? 'no details').slice(0, TEXT))

export const NO_DATA = 'nothing on this relay to test this with'
export const DROPPED = 'the connection dropped before this test finished'
export const UNFINISHED = 'this test could not finish'
export const NEEDS_AUTH = 'this relay asks for a login first'

const TRANSPORT = /connection (closed|error)|could not connect/i
const TIMEOUT = /timed out/i
const EMPTY = /without assertions/i

/** The auditor's words for a skip or an early end, in the page's. */
function reason(raw: string): string {
  if (/requires? auth/i.test(raw)) return NEEDS_AUTH
  if (/^error:/i.test(raw)) return UNFINISHED
  if (/prerequisites unavailable|requires samples|sampled|sample data/i.test(raw)) return NO_DATA
  return raw.replace(/^skipped:\s*/i, '')
}

/**
 * One result of the auditor (its ISuiteTestResult: `testKey` and the `passed` / `failed` / `skipped` assertions),
 * judged and trimmed. A failed assertion fails the test. What says nothing about the relay is a skip: a dropped
 * connection, a test that asserted nothing, or a timeout after the test's own conditions weren't met.
 * Notices, events and assertion texts carry relay-controlled strings: they are capped here and rendered as text.
 */
export function toTest(result: unknown): AuditTest {
  const r = rec(result)
  const [passed, failed, skipped] = [texts(r.passed), texts(r.failed), texts(r.skipped)]
  const dropped = failed.length > 0 && failed.every((m) => TRANSPORT.test(m))
  const moot =
    failed.length > 0 && failed.every((m) => EMPTY.test(m) || (TIMEOUT.test(m) && skipped.length > 0))
  const outcome: TestOutcome =
    dropped || moot
      ? 'skip'
      : failed.length || (r.pass !== true && !skipped.length)
        ? 'fail'
        : skipped.length
          ? 'skip'
          : 'pass'
  const why = dropped
    ? DROPPED
    : moot
      ? NO_DATA
      : outcome === 'fail'
        ? failed[0]
        : outcome === 'skip'
          ? reason(skipped[0]!)
          : undefined
  const events = list(r.events)
  return {
    key: String(r.testKey ?? 'unknown').slice(0, 80),
    outcome,
    ...(why ? { why } : {}),
    checks: [
      ...failed.map((text) => ({ outcome: 'fail' as const, text })),
      ...passed.map((text) => ({ outcome: 'pass' as const, text })),
      ...skipped.map((text) => ({ outcome: 'skip' as const, text: text.replace(/^skipped:\s*/i, '') })),
    ],
    filters: list(r.filters)
      .slice(0, 10)
      .map((f) => JSON.stringify(f).slice(0, 1000)),
    events: events.slice(0, EVENTS_SHOWN).map((e) => ({
      id: String(rec(e).id ?? '').slice(0, 64),
      kind: typeof rec(e).kind === 'number' ? (rec(e).kind as number) : null,
      pubkey: String(rec(e).pubkey ?? '').slice(0, 64),
    })),
    returned: events.length,
    notices: list(r.notices)
      .slice(0, 5)
      .map((n) => String(list(n)[1] ?? '').slice(0, TEXT))
      .filter(Boolean),
  }
}

const skippedTest = (key: string, why: string): AuditTest => ({
  key,
  outcome: 'skip',
  why,
  checks: [],
  filters: [],
  events: [],
  returned: 0,
  notices: [],
})

/** "NIP-01" for 1; the NIP number of an auditor suite key ("Nip01" → 1), or null. */
export const nipLabel = (n: number): string => `NIP-${String(n).padStart(2, '0')}`
export function suiteNip(key: string): number | null {
  const m = /(\d{1,4})/.exec(key)
  return m ? Number(m[1]) : null
}
/** The auditor's key for a NIP's suite: 1 → "Nip01". */
export const suiteKey = (n: number): string => `Nip${String(n).padStart(2, '0')}`

const infoOf = (nip: number): SuiteInfo | undefined => AUDIT_CATALOG.find((s) => s.nip === nip)

/** The suites a run covers, in run order: NIP-01 and NIP-11 always, the others when the relay says it supports them. */
export const plannedSuites = (nips: readonly number[]): number[] =>
  AUDIT_CATALOG.map((s) => s.nip).filter((n) => n === 1 || n === 11 || nips.includes(n))

const withLog = (log: string[], line: string): string[] => [...log, line].slice(-LOG_LIMIT)

/** Starts a run of `plan`. A partial run (one suite again) keeps the other suites' results. */
export function startAudit(state: AuditState, plan: readonly number[], now = Date.now()): AuditState {
  if (state.status === 'running') return state
  const fresh = (nip: number): AuditSuite => ({ nip, state: 'waiting', tests: [] })
  const kept = state.suites.filter((s) => !plan.includes(s.nip))
  const partial = kept.length > 0 && plan.length < state.suites.length
  return {
    status: 'running',
    suites: partial ? state.suites.map((s) => (plan.includes(s.nip) ? fresh(s.nip) : s)) : plan.map(fresh),
    current: null,
    log: ['audit started'],
    startedAt: now,
  }
}

const ended = (s: AuditState, status: AuditStatus, line: string, now: number): AuditState => ({
  ...s,
  status,
  current: null,
  finishedAt: now,
  log: withLog(s.log, line),
})

export const cancelAudit = (state: AuditState, now = Date.now()): AuditState =>
  state.status === 'running' ? ended(state, 'cancelled', 'audit stopped', now) : state

/** `nip`'s suite changed by `f`; a suite the plan lacks is added. */
function patch(s: AuditState, nip: number, f: (x: AuditSuite) => AuditSuite): AuditSuite[] {
  const has = s.suites.some((x) => x.nip === nip)
  const all: AuditSuite[] = has ? s.suites : [...s.suites, { nip, state: 'waiting', tests: [] }]
  return all.map((x) => (x.nip === nip ? f(x) : x))
}

export function reduceAudit(state: AuditState, msg: AuditMessage, now = Date.now()): AuditState {
  if (state.status !== 'running') return state
  if (msg.type === 'done') return ended(state, 'completed', 'audit completed', now)
  if (msg.type === 'unreachable')
    return { ...ended(state, 'error', 'error: the relay did not answer', now), unreachable: true }
  if (msg.type === 'error') {
    const error = msg.message.slice(0, TEXT)
    return { ...ended(state, 'error', `error: ${error.slice(0, 200)}`, now), error }
  }
  const nip = suiteNip(msg.suite)
  if (nip == null) return state
  const name = nipLabel(nip)
  switch (msg.type) {
    case 'suite:start':
      return {
        ...state,
        suites: patch(state, nip, (s) => ({ ...s, state: 'running' })),
        log: withLog(state.log, `${name} started`),
      }
    case 'test:start':
      return {
        ...state,
        current: { nip, key: msg.test, at: now },
        log: withLog(state.log, `${name} ${msg.test} started`),
      }
    case 'test:finish': {
      const { current } = state
      const timed = current?.nip === nip && current.key === msg.result.key
      const t = timed ? { ...msg.result, ms: Math.max(0, now - current.at) } : msg.result
      return {
        ...state,
        current: null,
        suites: patch(state, nip, (s) => ({ ...s, tests: [...s.tests.filter((x) => x.key !== t.key), t] })),
        log: withLog(state.log, `${name} ${t.key}: ${t.outcome}`),
      }
    }
    case 'suite:finish': {
      // the tests the suite never got to are skipped, with its reason: a finished run leaves nothing "waiting"
      const why = reason(msg.reason ?? '') || UNFINISHED
      return {
        ...state,
        current: null,
        ...(why === NEEDS_AUTH ? { auth: true } : {}),
        suites: patch(state, nip, (s) => {
          const left = (infoOf(nip)?.tests ?? []).filter(([id]) => !s.tests.some((t) => t.key === id))
          return {
            ...s,
            state: 'done',
            tests: [...s.tests, ...left.map(([id]) => skippedTest(id, why))],
            ...(left.length ? { reason: why } : {}),
          }
        }),
        log: withLog(state.log, `${name} finished`),
      }
    }
  }
}

export type TestRow = {
  id: string
  nip: number
  /** what a relay that passes does, in plain words */
  does: string
  state: TestOutcome | 'now' | 'wait'
  test: AuditTest | null
}
export type Counts = Record<TestOutcome, number> & { total: number }
export type SuiteView = {
  nip: number
  title: string
  state: AuditSuite['state']
  tests: TestRow[]
  counts: Counts
}

export function countRows(rows: readonly TestRow[]): Counts {
  const c: Counts = { pass: 0, fail: 0, skip: 0, total: rows.length }
  for (const r of rows) if (r.state === 'pass' || r.state === 'fail' || r.state === 'skip') c[r.state]++
  return c
}

/** Every suite of the run (before it, of the plan) with all its tests; tests the catalogue lacks are appended. */
export function suiteViews(nips: readonly number[], state: AuditState): SuiteView[] {
  const suites: AuditSuite[] = state.suites.length
    ? state.suites
    : plannedSuites(nips).map((nip) => ({ nip, state: 'waiting', tests: [] }))
  return suites.map((s) => {
    const info = infoOf(s.nip)
    const known = info?.tests ?? []
    const now = state.current?.nip === s.nip ? state.current.key : null
    const extra = [...s.tests.map((t) => t.key), ...(now ? [now] : [])].filter(
      (k, i, a) => a.indexOf(k) === i && !known.some(([id]) => id === k),
    )
    const tests = [...known, ...extra.map((k) => [k, k] as const)].map(([id, does]): TestRow => {
      const test = s.tests.find((t) => t.key === id) ?? null
      return { id, does, nip: s.nip, test, state: test?.outcome ?? (now === id ? 'now' : 'wait') }
    })
    return {
      nip: s.nip,
      title: info?.title ?? nipLabel(s.nip),
      state: s.state,
      tests,
      counts: countRows(tests),
    }
  })
}

export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** "16/20 pass", "skipped", or how many tests are waiting. */
export function tally(s: SuiteView): string {
  const { pass, fail, skip } = s.counts
  if (pass + fail) return `${pass}/${pass + fail} pass`
  return skip ? 'skipped' : plural(s.tests.length, 'test')
}

export const duration = (ms: number): string =>
  ms < 1000
    ? `${Math.round(ms)} ms`
    : ms < 60_000
      ? `${(ms / 1000).toFixed(1)} s`
      : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`

/** The page's headline and the line under it. */
export function verdict(state: AuditState, views: readonly SuiteView[], host: string): [string, string] {
  const c = countRows(views.flatMap((v) => v.tests))
  const done = c.pass + c.fail + c.skip
  const so = `${c.pass} passed, ${c.fail} failed, ${c.skip} skipped`
  switch (state.status) {
    case 'idle':
      return [
        'Not run yet',
        `${plural(c.total, 'test')} in ${plural(views.length, 'suite')}. Your browser connects to ${host}, publishes test events signed by a throwaway key and reads them back. Nothing is sent to nostr.watch.`,
      ]
    case 'running':
      return state.current || done
        ? [`Testing ${Math.min(done + 1, c.total)} of ${c.total}`, `${so} so far`]
        : [`Connecting to ${host}`, `${plural(c.total, 'test')} to run`]
    case 'cancelled':
      return [`Stopped after ${done} of ${plural(c.total, 'test')}`, so]
    case 'error':
      return state.unreachable
        ? [
            `Couldn't connect to ${host}`,
            'No tests ran, so this says nothing about how the relay behaves. It may be down, or refuse connections from browsers.',
          ]
        : ['The audit stopped early', done ? `${so} before it stopped` : 'No tests finished. Try again.']
    case 'completed': {
      if (state.auth)
        return [
          'This relay asks for a login first',
          'Only the login itself (NIP-42) was tested. The other suites need an account on the relay, so they were skipped, not failed.',
        ]
      const took = duration((state.finishedAt ?? 0) - (state.startedAt ?? 0))
      const judged = c.pass + c.fail
      return [
        judged ? `${c.pass} of ${plural(judged, 'test')} passed` : 'No test could be judged',
        `${c.skip ? `${c.skip} skipped because they could not be judged on this relay. ` : ''}Finished in ${took}.`,
      ]
    }
  }
}

/** The run as Markdown, for an issue or a note. */
export function auditReport(state: AuditState, views: readonly SuiteView[], url: string): string {
  const [title, sub] = verdict(state, views, url)
  const word = { pass: 'pass', fail: 'FAIL', skip: 'skip', now: 'not run', wait: 'not run' } as const
  const line = (s: string) => s.replace(/\s+/g, ' ')
  return [
    `# Relay audit: ${url}`,
    '',
    `${title}. ${sub}`,
    ...(state.finishedAt ? ['', `Run at ${new Date(state.finishedAt).toISOString()}`] : []),
    ...views.flatMap((v) => [
      '',
      `## ${nipLabel(v.nip)} ${v.title} (${tally(v)})`,
      '',
      ...v.tests.map(
        (t) => `- ${word[t.state]}: ${t.does} (${t.id})${t.test?.why ? `: ${line(whyOf(t))}` : ''}`,
      ),
    ]),
    '',
  ].join('\n')
}

/** Why a row failed or was skipped. A failed assertion is worded as what should have happened. */
export const whyOf = (r: TestRow): string =>
  !r.test?.why
    ? ''
    : r.state === 'fail' && !/timed out|failed:|advisory/i.test(r.test.why)
      ? `expected: ${r.test.why}`
      : r.test.why
