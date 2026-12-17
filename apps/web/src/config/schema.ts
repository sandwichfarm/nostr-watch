import { z } from 'zod'

export const SOURCE_IDS = ['rest', 'cvm', 'nip66'] as const
export const SNAPSHOT_SOURCES = ['nip66', 'rest', 'last-good'] as const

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
    liveness: z
      .object({ leniency: z.number().positive(), deadThreshold: z.string().regex(/^\d+[mhd]$/) })
      .strict(),
    snapshot: z
      .object({
        order: z.array(z.enum(SNAPSHOT_SOURCES)).min(1),
        offline: z.boolean(),
        sinceDays: z.number().int().positive(),
        strict: z.boolean(),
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
