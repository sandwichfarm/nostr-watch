import { describe, expect, it } from 'vitest'
import {
  cadenceSeconds,
  clockUtc,
  healthStates,
  matrixCells,
  matrixRows,
  sourceStates,
  srcName,
} from './view.ts'

describe('sources view', () => {
  it('names sources as the mockup does', () => {
    expect(['nip66', 'rest', 'cvm', 'x'].map(srcName)).toEqual(['nip-66', 'api', 'cvm', 'x'])
  })
  it('derives each state and the first live source', () => {
    expect(sourceStates(['nip66', 'rest', 'cvm'], ['nip66', 'rest', 'cvm'])).toEqual({
      states: { nip66: 'live', rest: 'live', cvm: 'live' },
      primary: 'nip66',
    })
    const s = sourceStates(['nip66', 'rest', 'cvm'], ['rest', 'cvm'], { rest: 'open' })
    expect(s.states).toEqual({ nip66: 'off', rest: 'down', cvm: 'live' })
    expect(s.primary).toBe('cvm')
    expect(sourceStates(['nip66'], []).primary).toBe('snapshot')
  })
  it('builds the matrix from the router capabilities, then the build routes', () => {
    const rows = matrixRows({ 'relays.live': ['nip66'], 'relays.list': ['nip66'] })
    expect(rows.map((r) => r.cap)).toEqual([
      'relays.list',
      'relay.state',
      'monitors.list',
      'relay.history',
      'relays.live',
    ])
    expect(rows[0]).toEqual({ cap: 'relays.list', can: ['nip66', 'rest', 'cvm'], snapshot: true })
    // history: rstate offers none (api and cvm), so nip-66 events and the build snapshot carry it
    expect(rows[3]).toEqual({ cap: 'relay.history', can: ['nip66'], snapshot: true })
    expect(rows[4]).toEqual({ cap: 'relays.live', can: ['nip66'], snapshot: false })
    expect(matrixRows().length).toBe(4)
  })
  it('marks who serves, who is next, who is down or off, and the snapshot', () => {
    const row = { cap: 'relays.list', can: ['nip66', 'rest', 'cvm'], snapshot: true }
    const order = ['nip66', 'rest', 'cvm']
    const all = matrixCells(row, order, { nip66: 'live', rest: 'live', cvm: 'live' })
    expect(all.cells.map((c) => c.text)).toEqual(['✓ serving', '›', '›'])
    expect(all.snapshot).toEqual({ text: '›', cls: 'muted' })
    const mixed = matrixCells(row, order, { nip66: 'down', rest: 'off', cvm: 'live' })
    expect(mixed.cells).toEqual([
      { text: '✕ down', cls: 'bad-text' },
      { text: 'off', cls: 'muted' },
      { text: '✓ serving', cls: 'ok-text' },
    ])
    const none = matrixCells({ cap: 'x', can: ['nip66'], snapshot: true }, order, { nip66: 'off' })
    expect(none.cells.map((c) => c.text)).toEqual(['off', '—', '—'])
    expect(none.snapshot).toEqual({ text: '✓ serving', cls: 'warn-text' })
    const live = matrixCells({ cap: 'relays.live', can: ['nip66'], snapshot: false }, order, { nip66: 'off' })
    expect(live.snapshot).toEqual({ text: '—', cls: 'faint' })
  })
  it('reads the cadence and formats a utc clock', () => {
    expect([cadenceSeconds('6h'), cadenceSeconds('30m'), cadenceSeconds('1d'), cadenceSeconds('x')]).toEqual([
      21600, 1800, 86400, 0,
    ])
    expect(clockUtc(1797503944)).toBe('10:39:04')
  })
  it('reads the health record as source states: down only after a recent failure', () => {
    const now = 1_000_000
    expect(
      healthStates(
        {
          sources: {
            nip66: { lastOk: now - 10, lastFail: now - 5, lat: [] },
            rest: { lastOk: now - 1, lastFail: now - 5, lat: [] },
            cvm: { lastFail: now - 700_000, lat: [] },
          },
          log: [],
        },
        now,
      ),
    ).toEqual({ nip66: 'down' })
    expect(healthStates({ sources: {}, log: [] })).toEqual({})
  })
})
