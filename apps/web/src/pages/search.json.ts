import { getSnapshot } from '../data/snapshot.ts'
import { searchData } from '../search/build.ts'

/** Build-time static file: what the header search looks through, fetched the first time it is used. */
export function GET() {
  return Response.json(searchData(getSnapshot()))
}
