// Browser-only wiring for storage selection. Pure logic lives in ./storage/*; this file only binds
// real globals (Worker, Web Locks, BroadcastChannel, nostr-idb) and is exercised by e2e tests.
import type { Channel } from './storage/rpc.ts'
import { detect, type StorageEnv } from './storage/select.ts'

export function startOpfsWorker(timeoutMs = 8000): Promise<Channel> {
  const worker = new Worker(new URL('../workers/opfs-sqlite.worker.ts', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => (worker.terminate(), reject(new Error('sqlite worker timeout'))),
      timeoutMs,
    )
    const onReady = (e: MessageEvent) => {
      if (e.data?.rpc !== 'nw-db' || !('ready' in e.data)) return
      clearTimeout(timer)
      worker.removeEventListener('message', onReady)
      if (e.data.ready) resolve(worker as unknown as Channel)
      else (worker.terminate(), reject(new Error(e.data.error ?? 'sqlite worker failed')))
    }
    worker.addEventListener('message', onReady)
  })
}

export function browserStorageEnv(): StorageEnv {
  return {
    ...detect(),
    startOpfsWorker,
    openIdb: async (name) => {
      const { openDB, NostrIDB } = await import('nostr-idb')
      const idb = new NostrIDB(await openDB(name))
      await idb.start()
      return idb as never
    },
    leader: {
      locks: navigator.locks as never,
      channel: (name) => new BroadcastChannel(name) as never,
    },
  }
}
