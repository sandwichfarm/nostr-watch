import type { Snapshot } from '../snapshot/schema.ts'

/** JSON twin envelope: every data.json has the same top-level shape. */
export function envelope<T>(kind: string, path: string, snap: Snapshot, data: T) {
  return {
    $schema: 'https://nostr.watch/schemas/twin-v1.json',
    kind,
    path,
    snapshotAt: snap.meta.snapshotAt,
    source: snap.meta.source,
    data,
  }
}
export const toJson = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`
