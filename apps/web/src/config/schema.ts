import { z } from 'zod'
import { MULTIPLIER } from '../domain/freshness.ts'

export const SOURCE_IDS = ['rest', 'cvm', 'nip66'] as const
/** How the build snapshot is produced: auto = API, then NIP-66. `fixture` is only for the `test` profile. */
export const SNAPSHOT_MODES = ['auto', 'api', 'nip66', 'fixture'] as const
/** NIP-66 freshness: a report is current while age ≤ the monitor's frequency × this (domain/freshness.ts). */
export const FRESHNESS_MULTIPLIER = MULTIPLIER

const hex64 = z.string().regex(/^[0-9a-f]{64}$/, 'expected a 64-char lowercase hex pubkey')
const wsUrl = z.string().regex(/^wss?:\/\/[^\s/?#]+[^\s]*$/, 'expected a ws:// or wss:// URL')
const httpUrl = z.url({ protocol: /^https?$/, error: 'expected an http(s) URL' })
const sourceId = z.enum(SOURCE_IDS)

export const configSchema = z
  .object({
    site: z
      .object({
        url: httpUrl,
        name: z.string().min(1),
        snapshotCadence: z.string().regex(/^\d+[mhd]$/),
      })
      .strict(),
    sources: z
      .object({
        enabled: z.array(sourceId).min(1),
        defaultOrder: z.array(sourceId).min(1),
        order: z.record(z.string(), z.array(sourceId).min(1)),
        userCanReorder: z.boolean(),
        userCanDisable: z.boolean(),
        rest: z
          .object({ base: httpUrl, timeoutMs: z.number().int().positive(), rps: z.number().positive() })
          .strict(),
        cvm: z
          .object({ pubkey: hex64, relays: z.array(wsUrl).min(1), timeoutMs: z.number().int().positive() })
          .strict(),
        nip66: z.object({ relays: z.array(wsUrl).min(1), indexers: z.array(wsUrl) }).strict(),
      })
      .strict(),
    monitors: z
      .object({
        defaults: z.array(hex64),
        minActive: z.number().int().nonnegative(),
        discover: z.boolean(),
        fallback: z.enum(['rank', 'none']),
      })
      .strict(),
    operators: z.object({ featured: z.array(hex64) }).strict(),
    liveness: z.object({ deadThreshold: z.string().regex(/^\d+[mhd]$/) }).strict(),
    nip66: z
      .object({
        freshnessMultiplier: z
          .number()
          .min(FRESHNESS_MULTIPLIER.min, `must be ≥ ${FRESHNESS_MULTIPLIER.min}`)
          .max(FRESHNESS_MULTIPLIER.max, `must be ≤ ${FRESHNESS_MULTIPLIER.max}`)
          // the same 0.05 grid the preference steps on, so the build default is a value the visitor can pick
          .refine(
            (v) => Math.abs(v / FRESHNESS_MULTIPLIER.step - Math.round(v / FRESHNESS_MULTIPLIER.step)) < 1e-9,
            `must be a multiple of ${FRESHNESS_MULTIPLIER.step}`,
          ),
      })
      .strict(),
    snapshot: z
      .object({
        mode: z.enum(SNAPSHOT_MODES),
        /** fall back to the last good snapshot (labelled) when every live mode fails */
        lastGood: z.boolean(),
        strict: z.boolean(),
        /** NIP-66 relays worth syncing beyond the seeds and the monitors' NIP-65 lists: cap */
        maxSyncRelays: z.number().int().positive(),
        /** per-relay sync budget, ms */
        relayTimeoutMs: z.number().int().positive(),
        /** whole NIP-66 fetch budget, ms */
        timeoutMs: z.number().int().positive(),
        concurrency: z.number().int().positive(),
        maxRelayPages: z.number().int().positive(),
        relayPageWindow: z.string().regex(/^\d+[mhd]$/),
      })
      .strict(),
    ui: z
      .object({
        theme: z.enum(['system', 'dark', 'light']),
        skin: z.string().min(1),
        font: z.string().min(1),
        density: z.enum(['auto', 'compact', 'comfortable']),
        motion: z.enum(['system', 'full', 'reduced', 'off']),
        defaultView: z.enum(['table', 'cards', 'map', 'globe', 'charts']),
        defaultPreset: z.string(),
        tablePageSize: z.number().int().positive(),
      })
      .strict(),
    features: z
      .object({
        globe: z.boolean(),
        map: z.boolean(),
        audit: z.boolean(),
        commandPalette: z.boolean(),
        cvmInBrowser: z.boolean(),
      })
      .strict(),
    security: z
      .object({ cspReportUri: z.string().optional(), extraConnectSrc: z.array(z.string()) })
      .strict(),
  })
  .strict()
  .superRefine((c, ctx) => {
    for (const id of c.sources.defaultOrder) {
      if (!c.sources.enabled.includes(id))
        ctx.addIssue({ code: 'custom', path: ['sources', 'defaultOrder'], message: `"${id}" is not enabled` })
    }
  })

export type NwConfig = z.infer<typeof configSchema>

/** Deep-partial input accepted by defineConfig and profile presets. */
export type NwConfigInput = { [K in keyof NwConfig]?: Partial<NwConfig[K]> }

export function defineConfig(c: NwConfigInput): NwConfigInput {
  return c
}
