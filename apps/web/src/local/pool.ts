import { TIMEOUT_MS, type Probe } from './protocol.ts'
import { probeTarget } from './targets.ts'

export type Pace = 'passive' | 'exhaustive' | 'fallback'
type Limits = { workers: number; sockets: number; opening: number }
export const LIMITS: Record<Pace, Limits> = {
  passive: { workers: 1, sockets: 2, opening: 2 },
  fallback: { workers: 2, sockets: 4, opening: 8 },
  exhaustive: { workers: 2, sockets: 32, opening: 8 },
}

type Reply = Probe | { url: string; opened: true } | { url: string; error: true }
export interface ProbeWorker {
  postMessage(url: string): void
  onmessage: ((event: MessageEvent<Reply>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  terminate(): void
}
type Slot = { worker: ProbeWorker; timers: Map<string, ReturnType<typeof setTimeout>> }

/**
 * A worker owns several independent sockets. Reuse workers for a sweep, release them when
 * idle. A manual request jumps the queue, but never duplicates a socket or bypasses the cap.
 */
export class ProbePool {
  private slots = new Set<Slot>()
  private queue = new Set<string>()
  private cursor = this.queue.values()
  private running = new Set<string>()
  private opening = new Set<string>()
  private timer?: ReturnType<typeof setTimeout>
  private nextStart = 0
  onProgress?: () => void

  constructor(
    private create: () => ProbeWorker,
    private result: (p: Probe) => void,
    private failed: () => void,
    private pace: Pace = 'fallback',
    private limits: Limits = LIMITS[pace],
  ) {}

  get pending() {
    return this.queue.size + this.running.size
  }
  get active() {
    return this.running.size
  }
  has(url: string) {
    return this.running.has(url) || this.queue.has(url)
  }

  enqueue(urls: string[], priority = false) {
    const accepted = priority ? new Set<string>() : this.queue
    for (const input of urls) {
      if (accepted.has(input) || this.running.has(input)) continue
      const url = probeTarget(input)
      if (url && !this.running.has(url)) accepted.add(url)
    }
    if (priority && accepted.size) {
      this.queue = new Set([...accepted, ...this.queue])
      this.cursor = this.queue.values()
      this.nextStart = 0
    }
    this.pump()
  }

  dropQueued(url: string) {
    if (!this.queue.delete(url)) return false
    if (!this.pending) this.stop()
    return true
  }

  stop() {
    clearTimeout(this.timer)
    this.nextStart = 0
    this.queue.clear()
    this.cursor = this.queue.values()
    this.running.clear()
    this.opening.clear()
    for (const slot of this.slots) {
      for (const timeout of slot.timers.values()) clearTimeout(timeout)
      slot.worker.terminate()
    }
    this.slots.clear()
  }

  private fail() {
    this.stop()
    this.failed()
  }

  private spawn(): Slot {
    const worker = this.create()
    const slot: Slot = { worker, timers: new Map() }
    this.slots.add(slot)
    worker.onerror = () => {
      if (this.slots.has(slot)) this.fail()
    }
    worker.onmessage = ({ data }) => {
      if (!this.slots.has(slot) || !slot.timers.has(data.url)) return
      if ('error' in data) return this.fail()
      this.opening.delete(data.url)
      if ('opened' in data) {
        const before = this.active
        this.pump()
        if (this.active > before) this.onProgress?.()
        return
      }
      clearTimeout(slot.timers.get(data.url))
      slot.timers.delete(data.url)
      this.running.delete(data.url)
      this.result(data)
      this.pump()
    }
    return slot
  }

  private pump() {
    clearTimeout(this.timer)
    if (!this.pending) return this.stop()
    const passive = this.pace === 'passive'
    const { workers, sockets, opening } = this.limits
    // Browsers throttle large bursts of pending WebSocket handshakes. As soon as one
    // connects we can start another, while the open sockets wait for their replies.
    while (this.queue.size && this.running.size < workers * sockets && this.opening.size < opening) {
      const delay = this.nextStart - Date.now()
      if (delay > 0) {
        this.timer = setTimeout(() => this.pump(), delay)
        break
      }
      try {
        const slot =
          this.slots.size < workers
            ? this.spawn()
            : [...this.slots].reduce((a, b) => (a.timers.size <= b.timers.size ? a : b))
        const url = this.cursor.next().value!
        this.queue.delete(url)
        this.running.add(url)
        this.opening.add(url)
        // A crashed or stalled worker must not block the queue indefinitely.
        slot.timers.set(
          url,
          setTimeout(() => this.fail(), TIMEOUT_MS + 5000),
        )
        slot.worker.postMessage(url)
        if (passive) this.nextStart = Date.now() + 2000
      } catch {
        this.fail()
        return
      }
    }
  }
}
