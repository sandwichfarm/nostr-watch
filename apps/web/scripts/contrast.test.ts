import { describe, expect, it } from 'vitest'
import { ALL, verdicts } from './contrast.mjs'

const pass = (v: number) => ({ bg: v, block: v, nested: v })
const sample = (text: number, state: number, relay: number) => ({
  text: { '--fg': pass(text), '--muted': pass(text), '--flash-text': pass(1.2) },
  graphics: { '--state-online': pass(state), '--state-stale': pass(state), '--state-offline': pass(state) },
  relay: pass(relay),
})

describe('contrast verdicts', () => {
  it('covers ten skins', () => expect(ALL).toHaveLength(10))
  it('passes AA values and ignores the transient flash text', () => {
    expect(verdicts({ 'x/dark': sample(4.5, 3, 4.5) })).toEqual([])
  })
  it('fails text < 4.5, state graphics < 3 and relay colours < 4.5', () => {
    const fails = verdicts({ 'x/light': sample(4.49, 2.9, 4.4) })
    expect(fails.some((f: string) => f.includes('text --fg'))).toBe(true)
    expect(fails.some((f: string) => f.includes('--state-online'))).toBe(true)
    expect(fails.some((f: string) => f.includes('relay colour'))).toBe(true)
  })
})
