import { TIMEOUT_MS, type Probe } from './protocol.ts'
import { probeTarget } from './targets.ts'

export type Pace = 'passive' | 'exhaustive' | 'fallback'
export interface ProbeWorker {
  postMessage(url: string): void
  onmessage: ((event: MessageEvent<Probe & { error?: boolean }>) => void) | null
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
  private running = new Set<string>()
  private timer?: ReturnType<typeof setTimeout>
  private nextStart = 0

  constructor(
    private create: () => ProbeWorker,
    private result: (p: Probe) => void,
    private failed: () => void,
    private pace: Pace = 'fallback',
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
    const accepted = new Set<string>()
    for (const input of urls) {
      const url = probeTarget(input)
      if (url && !this.running.has(url)) accepted.add(url)
    }
    if (priority) {
      this.queue = new Set([...accepted, ...this.queue])
      this.nextStart = 0
    } else for (const url of accepted) this.queue.add(url)
    this.pump()
  }

  stop() {
    clearTimeout(this.timer)
    this.nextStart = 0
    this.queue.clear()
    this.running.clear()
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
      if (data.error) return this.fail()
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
    const count = passive ? 1 : this.pace === 'exhaustive' ? 4 : 2
    const sockets = passive ? 2 : this.pace === 'exhaustive' ? 6 : 4
    while (this.queue.size && this.running.size < count * sockets) {
      const delay = this.nextStart - Date.now()
      if (delay > 0) {
        this.timer = setTimeout(() => this.pump(), delay)
        break
      }
      try {
        const slot =
          this.slots.size < count
            ? this.spawn()
            : [...this.slots].reduce((a, b) => (a.timers.size <= b.timers.size ? a : b))
        const url = this.queue.values().next().value!
        this.queue.delete(url)
        this.running.add(url)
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
