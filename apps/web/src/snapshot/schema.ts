import { z } from 'zod'

/**
 * Build-time snapshot contract (snapshotVersion 1).
 * Self-contained on purpose: src/domain/ may re-export or map these types, but the
 * snapshot pipeline must not depend on runtime modules.
 */
export const SNAPSHOT_VERSION = 1 as const

const hex64 = z.string().regex(/^[0-9a-f]{64}$/)
const ms = z.number().int().nonnegative().nullable()
const geo = z.tuple([z.number(), z.number()]).nullable()

export const observationSchema = z
  .object({ monitor: hex64, open: ms, read: ms, write: ms, at: z.number().int() })
  .strict()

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
  })
  .strict()

export const monitorSchema = z
  .object({
    pubkey: hex64,
    name: z.string().nullable(),
    nostrwatch: z.boolean(),
    frequency: z.number().int().positive(),
    checks: z.array(z.string()),
    networks: z.array(z.string()),
    geo,
    announced: z.number().int(),
    relaysSeen: z.number().int().nonnegative(),
    lastReport: z.number().int().nullable(),
  })
  .strict()

export const operatorSchema = z
  .object({
    pubkey: hex64,
    name: z.string().nullable(),
    /** the kind-0 profile's claimed NIP-05 and about text: untrusted, unverified. Optional, so a snapshot
        written before they were carried (last-good) still parses. */
    nip05: z.string().nullable().optional(),
    about: z.string().nullable().optional(),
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
      })
      .strict(),
    relays: z.array(relaySchema),
    monitors: z.array(monitorSchema),
    operators: z.array(operatorSchema),
    software: z.array(softwareSchema),
  })
  .strict()

export type Observation = z.infer<typeof observationSchema>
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
