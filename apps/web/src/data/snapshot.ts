import { existsSync } from 'node:fs'
import { readSnapshotFile } from '../snapshot/build.ts'
import type { Snapshot } from '../snapshot/schema.ts'

// The app root. import.meta.url isn't usable here: Astro bundles this module into dist/.prerender.
// Builds and tests run from apps/web; NW_APP_ROOT overrides.
const ROOT = process.env.NW_APP_ROOT ?? process.cwd()
let cached: Snapshot | undefined

/**
 * The build snapshot, loaded once per build (memoised), from `.cache/snapshot.json` (written by
 * `scripts/snapshot.ts`, which `pnpm build` runs first). Under NW_PROFILE=test it is the committed fixture.
 * Nothing else falls back to the fixture: a missing snapshot fails the build loudly.
 */
export function getSnapshot(
  root: string = ROOT,
  env: Record<string, string | undefined> = process.env,
): Snapshot {
  if (cached) return cached
  if (env.NW_PROFILE === 'test') return (cached = readSnapshotFile(`${root}/fixtures/snapshot.fixture.json`))
  const live = `${root}/.cache/snapshot.json`
  if (!existsSync(live))
    throw new Error(
      `no build snapshot at ${live}: run \`pnpm snapshot\` (pnpm build runs it first), or build with NW_PROFILE=test for the test fixture`,
    )
  const snap = readSnapshotFile(live)
  if (snap.meta.mode === 'fixture' || snap.meta.source === 'fixture')
    throw new Error(
      `${live} holds the test fixture: a production build never ships it. Run \`pnpm snapshot\` for a live one.`,
    )
  return (cached = snap)
}

/** Test hook. */
export function resetSnapshotCache() {
  cached = undefined
}
