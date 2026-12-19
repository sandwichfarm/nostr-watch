import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOrderHold, ORDER_EVERY_MS } from './order-hold.ts'

describe('order hold', () => {
  let busy = false
  const release = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    busy = false
    release.mockReset()
  })
  afterEach(() => void vi.useRealTimers())

  it('applies the order once per interval, however many bursts arrive', () => {
    const h = createOrderHold({ busy: () => busy, release })
    for (let t = 0; t < 4000; t += 500) {
      h.touch(true)
      vi.advanceTimersByTime(500)
    }
    expect(release).not.toHaveBeenCalled()
    vi.advanceTimersByTime(ORDER_EVERY_MS - 4000)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('an earlier burst never ends the hold of a later one', () => {
    const h = createOrderHold({ busy: () => busy, release, every: 0 })
    h.touch(true)
    vi.advanceTimersByTime(800)
    h.touch(true)
    vi.advanceTimersByTime(300) // the first burst's flash is over, the second's is not
    expect(release).not.toHaveBeenCalled()
    vi.advanceTimersByTime(750)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('a steady stream cannot hold the order for ever: once it is due, reports wait for the last flash', () => {
    const h = createOrderHold({ busy: () => busy, release })
    let deferred = 0
    for (let t = 0; t < 7000; t += 100) {
      if (h.defers()) deferred++
      else if (!release.mock.calls.length) h.touch(true)
      vi.advanceTimersByTime(100)
    }
    expect(deferred).toBeGreaterThan(0)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('waits while the visitor is in the rows, and applies when they leave', () => {
    const h = createOrderHold({ busy: () => busy, release })
    busy = true
    h.touch(true)
    vi.advanceTimersByTime(60_000)
    expect(h.defers()).toBe(false) // values keep updating in place
    expect(release).not.toHaveBeenCalled()
    busy = false
    h.look()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it("the visitor's own sort or filter ends the hold", () => {
    const h = createOrderHold({ busy: () => busy, release })
    h.touch(true)
    h.reset()
    vi.advanceTimersByTime(60_000)
    expect(release).not.toHaveBeenCalled()
  })
})
