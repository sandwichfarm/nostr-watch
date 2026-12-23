import { z } from 'zod'
import { lightningAddress } from '../domain/lightning-address.ts'

/**
 * Build-time snapshot contract (snapshotVersion 1).
 * Self-contained on purpose: src/domain/ may re-export or map these types, but the
 * snapshot pipeline must not depend on runtime modules.
 */
export const SNAPSHOT_VERSION = 1 as const

const hex64 = z.string().regex(/^[0-9a-f]{64}$/)
const ms = z.number().int().nonnegative().nullable()
const geo = z.tuple([z.number(), z.number()]).nullable()
// A signed kind-0 profile's address claim, normalised and syntax-checked at aggregation.
const lud16 = z
  .string()
  .refine((value) => lightningAddress(value) === value)
  .optional()

export const observationSchema = z
  .object({ monitor: hex64, open: ms, read: ms, write: ms, at: z.number().int() })
  .strict()

const ratio = z.number().min(0).max(1).nullable()

/** One monitor's open-RTT series on its own cadence: point i is the slot [start + i·step, start + (i+1)·step). */
export const rttSeriesSchema = z
  .object({ monitor: hex64, start: z.number().int(), step: z.number().int().positive(), points: z.array(ms) })
  .strict()

/** Where a capability's data came from (provenance), shown in the status bar and per panel. */
export const PROVENANCE = ['rest', 'cvm', 'rstate-events', 'nip66', 'last-good', 'fixture', 'none'] as const
export const provenanceSchema = z
  .object({
    source: z.enum(PROVENANCE),
    note: z.string().nullable(),
    monitors: z.number().int().nonnegative(),
  })
  .strict()

/** NIP-11-derived details (snapshot/relay-info.ts): sparse, every key optional */
const limitsSchema = z
  .object(
    Object.fromEntries(
      ['subs', 'filters', 'limit', 'subid', 'tags', 'content', 'message', 'pow', 'lower', 'upper'].map(
        (k) => [k, z.number().int().nonnegative().optional()],
      ),
    ),
  )
  .strict()
export const relayInfoSchema = z
  .object({
    nip11: z.boolean(),
    errors: z.number().int().nonnegative().optional(),
    icon: z.literal(true).optional(),
    banner: z.literal(true).optional(),
    retention: z.literal(true).optional(),
    opValid: z.boolean().optional(),
    limits: limitsSchema.optional(),
    fees: z
      .object({
        admission: z.string().max(40).optional(),
        subscription: z.string().max(40).optional(),
        publication: z.string().max(40).optional(),
      })
      .strict()
      .optional(),
    geohash: z.string().max(12).optional(),
  })
  .strict()
export type RelayInfo = z.infer<typeof relayInfoSchema>

export const relaySchema = z
  .object({
    url: z.string().regex(/^wss?:\/\//),
    host: z.string().min(1),
    proto: z.enum(['ws', 'wss']),
    network: z.string(),
    name: z.string().nullable(),
    description: z.string().nullable(),
    contact: z.string().nullable(),
    software: z
      .object({ url: z.string().nullable(), family: z.string().nullable(), version: z.string().nullable() })
      .strict(),
    nips: z.array(z.number().int().nonnegative()),
    rtt: z.object({ open: ms, read: ms, write: ms }).strict(),
    observations: z.array(observationSchema),
    cc: z.string().nullable(),
    country: z.string().nullable(),
    geo,
    isp: z.string().nullable(),
    asn: z.string().nullable(),
    operator: hex64.nullable(),
    requirements: z
      .object({ auth: z.boolean(), payment: z.boolean(), pow: z.boolean(), writes: z.boolean() })
      .strict(),
    seenBy: z.number().int().nonnegative(),
    lastSeen: z.number().int(),
    state: z.enum(['online', 'stale', 'offline']),
    /** history (optional: a snapshot from a source without history, or older last-good, has none) */
    uptime30d: z.number().min(0).max(100).nullable().optional(),
    uptimeDays: z.array(ratio).max(30).nullable().optional(),
    rttSeries: z.array(rttSeriesSchema).optional(),
    /** relative change of the open RTT over the 24 h series (last vs first, same monitor) */
    rttDelta24h: z.number().nullable().optional(),
    /** NIP-11 details and the geohash, from the newest report (optional: older snapshots and API sources) */
    info: relayInfoSchema.optional(),
    /** NIP-11 `icon` and `banner` as the relay publishes them (http(s) only). The build copies them to the site
        (scripts/relay-media.ts); pages show the copies, never these URLs. Optional: older snapshots lack them. */
    media: z
      .object({ icon: z.string().max(1024).optional(), banner: z.string().max(1024).optional() })
      .strict()
      .optional(),
  })
  .strict()

const changeValue = z.string().min(1).max(200).nullable().optional()
const nipList = z.array(z.number().int().nonnegative()).optional()
/** A change a monitor reported on a relay (snapshot/changes.ts): an earlier value that isn't known has no `from`. */
export const changeSchema = z
  .object({
    url: z.string().regex(/^wss?:\/\//),
    field: z.enum(['software', 'version', 'pubkey', 'self', 'nips', 'name']),
    at: z.number().int(),
    monitor: hex64,
    from: changeValue,
    to: changeValue,
    added: nipList,
    removed: nipList,
  })
  .strict()

export const monitorSchema = z
  .object({
    pubkey: hex64,
    name: z.string().nullable(),
    lud16,
    nostrwatch: z.boolean(),
    frequency: z.number().int().positive(),
    checks: z.array(z.string()),
    networks: z.array(z.string()),
    geo,
    announced: z.number().int(),
    relaysSeen: z.number().int().nonnegative(),
    lastReport: z.number().int().nullable(),
    /** a monitor outside the build's set: how many relays it currently reports (counted at build from its own
        reports), null when unknown. Absent for the build's monitors (relaysSeen) and in older snapshots. */
    relaysReported: z.number().int().nonnegative().nullable().optional(),
    /** a monitor outside the build's set: the relays it currently reports, as [url, its open RTT]. They're kept here
        and not in the relays' observations, so they never count towards a relay's state, RTT or seenBy. */
    reports: z.array(z.tuple([z.string(), ms])).optional(),
    /** how this monitor's reports compare with the other monitors' on the same relays, per fact (domain/agreement.ts
        › FACTS, Tally): RTT deviation counts, or [matched the most common, compared, matched all]. Absent when it
        shares no fact with another monitor, and in older snapshots. */
    agreement: z
      .record(z.string().regex(/^[a-z]+$/), z.array(z.number().int().nonnegative()).min(2).max(11))
      .optional(),
  })
  .strict()

export const operatorSchema = z
  .object({
    pubkey: hex64,
    name: z.string().nullable(),
    lud16,
    /** the kind-0 profile's claimed NIP-05 and about text: untrusted, unverified. Optional, so a snapshot
        written before they were carried (last-good) still parses. */
    nip05: z.string().nullable().optional(),
    about: z.string().nullable().optional(),
    /** the profile's picture URL (http(s) only). The build copies it to the site (scripts/relay-media.ts); pages
        show the copy, never this URL. */
    picture: z.string().max(1024).optional(),
    relays: z.array(z.string()),
  })
  .strict()

export const softwareSchema = z
  .object({
    family: z.string(),
    url: z.string().nullable(),
    relays: z.number().int().nonnegative(),
    versions: z.record(z.string(), z.number().int().nonnegative()),
  })
  .strict()

export const snapshotSchema = z
  .object({
    snapshotVersion: z.literal(SNAPSHOT_VERSION),
    meta: z
      .object({
        snapshotAt: z.number().int(),
        fetchedAt: z.string(),
        source: z.enum(['nip66', 'rest', 'last-good', 'fixture']),
        /** the mode that produced the data (for last-good: the mode that produced it originally) */
        mode: z.enum(['api', 'nip66', 'fixture']).optional(),
        /** per-capability provenance: state, monitors, history, trends */
        provenance: z.record(z.string(), provenanceSchema).optional(),
        freshnessMultiplier: z.number().min(1).max(2).optional(),
        elapsedMs: z.number().int().nonnegative().optional(),
        sources: z.object({ relays: z.array(z.string()), indexers: z.array(z.string()) }).strict(),
        counts: z.record(z.string(), z.number().int().nonnegative()),
        degraded: z.array(z.string()),
        synthesized: z.array(z.string()).max(0, 'production snapshots never synthesize data'),
      })
      .strict(),
    network: z
      .object({
        relays: z.number().int().nonnegative(),
        online: z.number().int().nonnegative(),
        stale: z.number().int().nonnegative(),
        offline: z.number().int().nonnegative(),
        monitors: z.number().int().nonnegative(),
        operators: z.number().int().nonnegative(),
        software: z.number().int().nonnegative(),
        medianOpen: ms,
        byNetwork: z
          .record(z.string(), z.object({ relays: z.number().int(), online: z.number().int() }).strict())
          .optional(),
        /** network trend series (one slot per step), from rstate 1166 or raw 1066 heartbeats */
        trends: z
          .object({
            start: z.number().int(),
            step: z.number().int().positive(),
            online: z.array(z.number().int().nonnegative().nullable()),
            medianOpen: z.array(ms),
          })
          .strict()
          .nullable()
          .optional(),
      })
      .strict(),
    relays: z.array(relaySchema),
    monitors: z.array(monitorSchema),
    operators: z.array(operatorSchema),
    software: z.array(softwareSchema),
    /** what changed on the relays in the last 24 h, newest first; absent when no history could be read */
    changes: z.array(changeSchema).optional(),
  })
  .strict()

export type Observation = z.infer<typeof observationSchema>
export type RttSeries = z.infer<typeof rttSeriesSchema>
export type Provenance = z.infer<typeof provenanceSchema>
export type SnapshotRelay = z.infer<typeof relaySchema>
export type SnapshotMonitor = z.infer<typeof monitorSchema>
export type SnapshotOperator = z.infer<typeof operatorSchema>
export type SnapshotSoftware = z.infer<typeof softwareSchema>
export type Snapshot = z.infer<typeof snapshotSchema>

/** Minimal signed-event shape the pipeline reads (NIP-01). */
export interface RawEvent {
  id: string
  pubkey: string
  created_at: number
  kind: number
  tags: string[][]
  content: string
  sig: string
}

export class SnapshotError extends Error {}

export function parseSnapshot(input: unknown): Snapshot {
  const r = snapshotSchema.safeParse(input)
  if (!r.success) {
    const first = r.error.issues[0]
    throw new SnapshotError(`invalid snapshot at ${first?.path.join('.') || '(root)'}: ${first?.message}`)
  }
  return r.data
}
