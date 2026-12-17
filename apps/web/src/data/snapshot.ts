import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readSnapshotFile } from '../snapshot/build.ts'
import type { Snapshot } from '../snapshot/schema.ts'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
let cached: Snapshot | undefined

/**
 * The build snapshot, loaded once per build (memoised). Reads `.cache/snapshot.json`
 * (written by `scripts/snapshot.ts`), else the committed fixture so offline builds work.
 */
export function getSnapshot(root: string = ROOT): Snapshot {
  if (cached) return cached
  const live = `${root}/.cache/snapshot.json`
  cached = readSnapshotFile(existsSync(live) ? live : `${root}/fixtures/snapshot.fixture.json`)
  return cached
}

/** Test hook. */
export function resetSnapshotCache() {
  cached = undefined
}
