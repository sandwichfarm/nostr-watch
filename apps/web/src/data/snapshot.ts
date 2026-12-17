import { existsSync } from 'node:fs'
import { readSnapshotFile } from '../snapshot/build.ts'
import type { Snapshot } from '../snapshot/schema.ts'

// The app root. import.meta.url isn't usable here: Astro bundles this module into dist/.prerender.
// Builds and tests run from apps/web; NW_APP_ROOT overrides.
const ROOT = process.env.NW_APP_ROOT ?? process.cwd()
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
