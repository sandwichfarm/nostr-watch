import { getSnapshot } from '../../data/snapshot.ts'
import { watchSeed } from '../../watch/seed.ts'

export function GET() {
  return Response.json(watchSeed(getSnapshot()))
}
