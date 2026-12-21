import { existsSync, readFileSync } from 'node:fs'
import { SOFTWARE_GIT_FILE, readSoftwareGit, type SoftwareGitFile } from '../snapshot/software-git.ts'
import type { SoftwareGit } from '../domain/software-git.ts'

// The families' git data (scripts/software-git.ts), read once per build. Under NW_PROFILE=test it is the committed
// fixture. Without the file (NW_SOFTWARE_GIT=off, a first build offline) no family has git data and the software
// pages show no git section.
const ROOT = process.env.NW_APP_ROOT ?? process.cwd()
let cached: SoftwareGitFile | undefined

export function softwareGitFile(
  root: string = ROOT,
  env: Record<string, string | undefined> = process.env,
): SoftwareGitFile {
  if (cached) return cached
  const p =
    env.NW_PROFILE === 'test'
      ? `${root}/fixtures/software-git.fixture.json`
      : `${root}/.cache/${SOFTWARE_GIT_FILE}`
  let raw: unknown = null
  try {
    raw = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null
  } catch {
    raw = null
  }
  return (cached = readSoftwareGit(raw))
}

/** One family's git data, or null when its repository couldn't be read. */
export const softwareGitOf = (family: string): SoftwareGit | null =>
  softwareGitFile().families[family] ?? null

/** Test hook. */
export function resetSoftwareGitCache() {
  cached = undefined
}
