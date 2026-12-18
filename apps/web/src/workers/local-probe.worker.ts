/// <reference lib="webworker" />
import { probeRelay } from '../local/protocol.ts'

const worker = self as unknown as DedicatedWorkerGlobalScope
worker.onmessage = async ({ data }: MessageEvent<string>) => {
  try {
    worker.postMessage(await probeRelay(data))
  } catch {
    worker.postMessage({ url: data, error: true })
  }
}
