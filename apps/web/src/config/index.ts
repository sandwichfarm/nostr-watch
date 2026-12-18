import { resolveConfig } from './load.ts'
import userConfig from '../../nw.config.ts'

export type { NwConfig } from './schema.ts'

/** Resolved build config. Evaluated at build time; env overrides apply via import.meta.env/process.env. */
export const config = resolveConfig(userConfig, typeof process !== 'undefined' ? process.env : {})

/** Publish the same build-approved CVM endpoint for the directory, account and single-relay views. */
export const browserCvm =
  config.sources.enabled.includes('cvm') && config.features.cvmInBrowser
    ? [config.sources.cvm.pubkey, ...config.sources.cvm.relays].join(',')
    : undefined
