// When live reports may re-order the rows. Values update in place at once; the order they lead to waits until
//   1. the pointer and the keyboard focus are outside the rows,
//   2. every flash has ended (moving a row would restart its animation), and
//   3. `every` ms have passed since the order last changed.
// One timer for all bursts. Reports never stop on a busy network, so once an order is due, new reports wait for
// the flashes in flight (at most one flash) instead of starting more: `defers()` tells the caller to queue them.
import { FLASH_MS } from '../../motion/flash.ts'

export const ORDER_EVERY_MS = 5000
const FLASH_HOLD = FLASH_MS + 50
/** while the visitor is in the rows, look again this often (a focused row can be removed without a blur) */
const LOOK_MS = 1000

type Deps = {
  /** the pointer or the keyboard focus is inside the rows */
  busy: () => boolean
  /** apply the order now */
  release: () => void
  every?: number
  now?: () => number
}

export function createOrderHold({ busy, release, every = ORDER_EVERY_MS, now = () => Date.now() }: Deps) {
  let held = false
  let flashUntil = 0
  let nextAt = now() + every
  let timer: ReturnType<typeof setTimeout> | undefined

  const plan = () => {
    clearTimeout(timer)
    if (!held) return
    const wait = Math.max(flashUntil, nextAt) - now()
    if (wait > 0) timer = setTimeout(plan, wait)
    else if (busy()) timer = setTimeout(plan, LOOK_MS)
    else {
      reset()
      release()
    }
  }
  /** the order on screen is current (applied, or the visitor sorted or filtered) */
  const reset = () => {
    clearTimeout(timer)
    held = false
    nextAt = now() + every
  }
  return {
    /** reports changed some rows; `flashed` when they also flash */
    touch(flashed: boolean) {
      held = true
      if (flashed) flashUntil = now() + FLASH_HOLD
      plan()
    },
    defers: () => held && now() >= nextAt && now() < flashUntil && !busy(),
    /** the pointer or the focus left the rows */
    look: plan,
    reset,
    stop: () => clearTimeout(timer),
  }
}
