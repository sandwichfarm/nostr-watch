// Where the header switch and status bar send the reader: the matching page in another suite, or its home.
import { COUNTERPARTS, SUITES, type SuiteId } from '../suites'

export const SUITE_IDS = Object.keys(SUITES) as SuiteId[]

const slugOf = (rel: string) => rel.replace(/\.md$/, '').replace(/(^|\/)index$/, '$1').replace(/\/$/, '')
const href = (suite: SuiteId, slug: string) => `/${suite}/${slug ? `${slug}.html` : ''}`

export function suiteLinks(current: SuiteId, relativePath: string) {
  const slug = slugOf(relativePath)
  const row = COUNTERPARTS.find((r) => r[current] === slug)
  return SUITE_IDS.map((id) => ({
    id,
    label: SUITES[id].label,
    short: SUITES[id].short,
    current: id === current,
    href: id === current ? href(id, '') : href(id, row?.[id] ?? ''),
  }))
}
