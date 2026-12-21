import { configSchema, type NwConfig, type NwConfigInput } from './schema.ts'
import { DEFAULTS } from './defaults.ts'
import { PROFILES } from './profiles.ts'
import userConfig from '../../nw.config.ts'

type Env = Record<string, string | undefined>
type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isObj(base) || !isObj(patch)) return (patch === undefined ? base : patch) as T
  const out: Obj = { ...base }
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(out[k]) && isObj(v) ? deepMerge(out[k], v) : v
  return out as T
}

const norm = (s: string) => s.toLowerCase().replace(/_/g, '')

/** Coerce an env string to the type of the default value at the same path. */
export function coerce(raw: string, like: unknown, key: string): unknown {
  if (Array.isArray(like))
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  if (typeof like === 'number') {
    const n = Number(raw)
    if (!Number.isFinite(n)) throw new Error(`${key}: expected a number, got "${raw}"`)
    return n
  }
  if (typeof like === 'boolean') {
    if (/^(1|true|yes|on)$/i.test(raw)) return true
    if (/^(0|false|no|off)$/i.test(raw)) return false
    throw new Error(`${key}: expected a boolean, got "${raw}"`)
  }
  return raw
}

// switches the build scripts read themselves (scripts/relay-media.ts, scripts/software-git.ts), not config keys
const SCRIPT_ENV = new Set(['NW_RELAY_MEDIA', 'NW_SOFTWARE_GIT', 'NW_SOFTWARE_GIT_DEBUG', 'NW_SYNTHETIC_DNS'])

/** Apply NW_A__B__C=value overrides. Segment matching ignores case and underscores. */
export function applyEnv(base: NwConfig, env: Env): NwConfig {
  let out: NwConfig = base
  for (const [key, raw] of Object.entries(env)) {
    if (SCRIPT_ENV.has(key)) continue
    if (!key.startsWith('NW_') || key === 'NW_PROFILE' || key.startsWith('NW_CONTRACT_') || raw === undefined)
      continue
    const segs = key.slice(3).split('__')
    const path: string[] = []
    let node: unknown = out
    for (const seg of segs) {
      if (!isObj(node)) throw new Error(`${key}: "${path.join('.')}" is not an object`)
      const match = Object.keys(node).find((k) => norm(k) === norm(seg))
      if (match === undefined)
        throw new Error(`${key}: unknown config key "${[...path, seg.toLowerCase()].join('.')}"`)
      path.push(match)
      node = node[match]
    }
    let patch: unknown = coerce(raw, node, key)
    for (let i = path.length - 1; i >= 0; i--) patch = { [path[i]!]: patch }
    out = deepMerge(out, patch)
  }
  return out
}

export class ConfigError extends Error {}

export function resolveConfig(input: NwConfigInput = {}, env: Env = {}): Readonly<NwConfig> {
  const profileName = env.NW_PROFILE ?? 'production'
  const profile = PROFILES[profileName]
  if (!profile)
    throw new ConfigError(
      `NW_PROFILE: unknown profile "${profileName}" (${Object.keys(PROFILES).join(', ')})`,
    )
  let merged = deepMerge(deepMerge(DEFAULTS, profile), input)
  try {
    merged = applyEnv(merged, env)
  } catch (e) {
    throw new ConfigError(`Invalid build config: ${(e as Error).message}`)
  }
  const parsed = configSchema.safeParse(merged)
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
    throw new ConfigError(`Invalid build config:\n${lines.join('\n')}`)
  }
  if (parsed.data.snapshot.mode === 'fixture' && profileName !== 'test')
    throw new ConfigError(
      'Invalid build config:\n  - snapshot.mode: "fixture" is only allowed with NW_PROFILE=test (production builds never use the test fixture)',
    )
  return deepFreeze(parsed.data)
}

export function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    for (const v of Object.values(o)) deepFreeze(v)
    Object.freeze(o)
  }
  return o
}

/** Node-side loader used by astro.config.mjs and build scripts. */
export function loadConfig(env: Env = process.env): Readonly<NwConfig> {
  return resolveConfig(userConfig, env)
}
