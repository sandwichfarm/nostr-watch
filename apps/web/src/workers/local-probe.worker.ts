/// <reference lib="webworker" />
import { probeRelay } from '../local/protocol.ts'

const worker = self as unknown as DedicatedWorkerGlobalScope
worker.onmessage = async ({ data }: MessageEvent<string>) => {
  try {
    const opened = () => worker.postMessage({ url: data, opened: true })
    worker.postMessage(await probeRelay(data, WebSocket, opened))
  } catch {
    worker.postMessage({ url: data, error: true })
  }
}
