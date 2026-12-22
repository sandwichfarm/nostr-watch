import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AUDIT_CATALOG } from './audit-catalog'
import { toAuditView } from '../../prefs/audit-views'
import { recorded } from './audit-recorded'
import {
  auditReport,
  cancelAudit,
  countRows,
  DROPPED,
  duration,
  initialAudit,
  isAuditableRelayUrl,
  LOG_LIMIT,
  NEEDS_AUTH,
  NO_DATA,
  nipLabel,
  plannedSuites,
  reduceAudit,
  startAudit,
  suiteKey,
  suiteNip,
  suiteViews,
  tally,
  toTest,
  UNFINISHED,
  verdict,
  whyOf,
  type AuditMessage,
  type AuditState,
} from './audit-model'

const NIPS = [1, 9, 11, 40, 42, 45, 70]
const play = (msgs: AuditMessage[], nips = NIPS): AuditState => {
  let now = 0
  return msgs.reduce(
    (s, m) => reduceAudit(s, m, (now += 100)),
    startAudit(initialAudit(), plannedSuites(nips), 0),
  )
}
const a = (message: string) => ({ message })

describe('audit catalogue', () => {
  it('lists every test of the auditor, in the order it runs them', () => {
    const lib = new URL('../../../../../libraries/auditor/src/nips/', import.meta.url)
    const manifest = readFileSync(new URL('suite-test-manifest.js', lib), 'utf8')
    const nips = [...manifest.matchAll(/^\s*Nip(\d+):/gm)].map((m) => Number(m[1]))
    expect(AUDIT_CATALOG.map((s) => s.nip).sort((x, y) => x - y)).toEqual(nips.sort((x, y) => x - y))
    for (const s of AUDIT_CATALOG) {
      const index = readFileSync(new URL(`${suiteKey(s.nip)}/tests/index.ts`, lib), 'utf8')
      const ids = [...index.matchAll(/default as (\w+)/g)].map((m) => m[1])
      expect(s.tests.map(([id]) => id)).toEqual(ids)
    }
  })

  it('plans NIP-01 and NIP-11 plus what the relay supports, NIP-42 first', () => {
    expect(plannedSuites([])).toEqual([1, 11])
    expect(plannedSuites([9, 999, 42])).toEqual([42, 1, 9, 11])
    expect([nipLabel(1), suiteKey(9), suiteNip('Nip09'), suiteNip('misc')]).toEqual([
      'NIP-01',
      'Nip09',
      9,
      null,
    ])
  })
})

describe('audit results', () => {
  it('judges by the assertions: any failure fails, else any skip skips', () => {
    expect(toTest({ testKey: 'A', pass: true, passed: [a('ok')], failed: [], skipped: [] })).toMatchObject({
      key: 'A',
      outcome: 'pass',
    })
    const mixed = toTest({ testKey: 'B', passed: [a('x')], failed: [a('y')], skipped: [a('z')] })
    expect(mixed).toMatchObject({ outcome: 'fail', why: 'y' })
    expect(mixed.checks.map((c) => c.outcome)).toEqual(['fail', 'pass', 'skip'])
    expect(toTest({ skipped: [a('Skipped: no kind 3 events found')] })).toMatchObject({
      outcome: 'skip',
      why: 'no kind 3 events found',
    })
    expect(toTest({ skipped: [a('Skipped: test prerequisites unavailable')] }).why).toBe(NO_DATA)
    expect(toTest(null)).toMatchObject({ key: 'unknown', outcome: 'fail', checks: [] })
  })

  it('never blames the relay for what says nothing about it', () => {
    const f = (...failed: string[]) => toTest({ failed: failed.map(a) })
    expect(f('Connection closed before test completion')).toMatchObject({ outcome: 'skip', why: DROPPED })
    expect(f('Connection error', 'returned at least one event').outcome).toBe('fail')
    expect(f('Test completed without assertions')).toMatchObject({ outcome: 'skip', why: NO_DATA })
    expect(f('Test timed out after 10000ms').outcome).toBe('fail')
    expect(toTest({ failed: [a('Test timed out after 10000ms')], skipped: [a('x')] }).outcome).toBe('skip')
  })

  it('caps what the relay controls', () => {
    const t = toTest({
      pass: true,
      passed: [a('x'.repeat(900))],
      events: Array.from({ length: 9 }, () => ({ id: 'f'.repeat(99), kind: '1', pubkey: 7 })),
      notices: [['NOTICE', 'n'.repeat(900)], ['NOTICE'], 'bad'],
      filters: [{ ids: ['z'.repeat(5000)] }],
    })
    expect(t.checks[0]!.text).toHaveLength(500)
    expect([t.events.length, t.returned, t.events[0]!.id.length, t.events[0]!.kind]).toEqual([5, 9, 64, null])
    expect(t.notices).toEqual(['n'.repeat(500)])
    expect(t.filters[0]).toHaveLength(1000)
  })
})

describe('audit run', () => {
  it('puts every recorded result on its own test', () => {
    const s = play(recorded())
    const views = suiteViews(NIPS, s)
    const rows = views.flatMap((v) => v.tests)
    expect(s.status).toBe('completed')
    expect(countRows(rows)).toEqual({ pass: 22, fail: 12, skip: 9, total: 43 })
    expect(rows.every((r) => r.test && r.does !== r.id)).toBe(true)
    expect(rows.find((r) => r.id === 'FilterLimitOrder')).toMatchObject({ state: 'fail', test: { ms: 100 } })
    expect(views.map(tally)).toEqual([
      '0/6 pass',
      '16/20 pass',
      '3/4 pass',
      'skipped',
      '1/2 pass',
      '1/1 pass',
      '1/1 pass',
    ])
    expect(auditReport(s, views, 'wss://r.example/')).toContain('## NIP-01 Basic protocol (16/20 pass)')
  })

  it('marks the test that is really running', () => {
    const s = play([
      { type: 'suite:start', suite: 'Nip01' },
      { type: 'test:start', suite: 'Nip01', test: 'FilterTags' },
    ])
    const now = suiteViews(NIPS, s).flatMap((v) => v.tests.filter((t) => t.state === 'now'))
    expect(now.map((t) => t.id)).toEqual(['FilterTags'])
    const odd = play([
      { type: 'test:start', suite: 'Nip99', test: 'New' },
      { type: 'suite:start', suite: 'Nip99' },
    ])
    expect(suiteViews(NIPS, odd).at(-1)).toMatchObject({
      title: 'NIP-99',
      tests: [{ id: 'New', state: 'now' }],
    })
  })

  it('skips the tests a suite never got to, with its reason', () => {
    const s = play([
      { type: 'suite:start', suite: 'Nip01' },
      { type: 'suite:finish', suite: 'Nip01', reason: 'relay requires auth' },
      { type: 'suite:start', suite: 'Nip45' },
      { type: 'suite:finish', suite: 'Nip45', reason: "Error: reading 'split'" },
      { type: 'done' },
    ])
    const views = suiteViews(NIPS, s)
    expect(views[1]!.tests.every((t) => t.test?.why === NEEDS_AUTH)).toBe(true)
    expect(views.find((v) => v.nip === 45)!.tests[0]!.test?.why).toBe(UNFINISHED)
    expect(verdict(s, views, 'r')[0]).toBe('This relay asks for a login first')
  })

  it('reruns one suite and keeps the others', () => {
    const s = startAudit(play(recorded()), [45], 1)
    expect(countRows(suiteViews(NIPS, s).flatMap((v) => v.tests)).total).toBe(43)
    expect(s.suites.find((x) => x.nip === 45)!.tests).toEqual([])
    expect(s.suites.find((x) => x.nip === 1)!.tests).toHaveLength(23)
    expect(startAudit(play(recorded()), plannedSuites(NIPS)).suites.every((x) => !x.tests.length)).toBe(true)
  })

  it('stops, errors and caps its log; ignores events when not running', () => {
    const idle = initialAudit()
    expect(reduceAudit(idle, { type: 'done' })).toBe(idle)
    expect(cancelAudit(idle)).toBe(idle)
    const run = startAudit(idle, [1], 0)
    expect(startAudit(run, [1])).toBe(run)
    expect(reduceAudit(run, { type: 'suite:start', suite: 'misc' })).toBe(run)
    const v = (s: AuditState) => verdict(s, suiteViews([], s), 'r')[0]
    expect(v(idle)).toBe('Not run yet')
    expect(v(run)).toBe('Connecting to r')
    expect(v(cancelAudit(run, 5))).toBe('Stopped after 0 of 23 tests')
    expect(v(reduceAudit(run, { type: 'done' }))).toBe('No test could be judged')
    expect(v(reduceAudit(run, { type: 'unreachable' }))).toBe("Couldn't connect to r")
    const e = reduceAudit(run, { type: 'error', message: 'boom'.repeat(200) })
    expect([v(e), e.error!.length]).toEqual(['The audit stopped early', 500])
    const long = Array.from(
      { length: LOG_LIMIT + 9 },
      () => ({ type: 'suite:start', suite: 'Nip01' }) as const,
    )
    expect(play(long).log).toHaveLength(LOG_LIMIT)
  })

  it('words reasons, durations and layouts', () => {
    const row = (why: string) =>
      whyOf({ id: 'x', nip: 1, does: 'x', state: 'fail', test: { ...toTest({ failed: [a(why)] }) } })
    expect(row('since is inclusive')).toBe('expected: since is inclusive')
    expect(row('Test timed out after 10000ms')).toBe('Test timed out after 10000ms')
    expect([duration(12), duration(3210), duration(65_000)]).toEqual(['12 ms', '3.2 s', '1 min 5 s'])
    expect([toAuditView('cards'), toAuditView('x')]).toEqual(['cards', 'board'])
  })

  it('accepts only ws(s) relay urls without credentials', () => {
    expect(isAuditableRelayUrl('ws://relay.example.com:8080/x')).toBe(true)
    for (const bad of [
      'https://x.com',
      'javascript:alert(1)',
      'wss://u:p@x.com',
      '',
      'nope',
      42,
      'wss://' + 'a'.repeat(2100),
    ])
      expect(isAuditableRelayUrl(bad)).toBe(false)
  })
})
