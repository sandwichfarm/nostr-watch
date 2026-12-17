import { resolveConfig } from './load.ts'
import userConfig from '../../nw.config.ts'

export type { NwConfig } from './schema.ts'

/** Resolved build config. Evaluated at build time; env overrides apply via import.meta.env/process.env. */
export const config = resolveConfig(userConfig, typeof process !== 'undefined' ? process.env : {})
