// The monitor page's agreement: the vitals tile and the per-fact breakdown follow the visitor's choice of facts
// (prefs › monitors.agreement). The page is prerendered with the default facts; this repaints with the visitor's,
// and the breakdown's switches change that same preference (the preferences page has it too).
import { prefs, type PrefKey } from '../prefs/index.ts'
import { FACT_KEYS, agreementLabel, combine, type Tallies } from '../domain/agreement.ts'

const KEY = 'monitors.agreement' as PrefKey

function tallies(root: HTMLElement): Tallies {
  try {
    const t: unknown = JSON.parse(root.dataset.tallies ?? '{}')
    return t && typeof t === 'object' ? (t as Tallies) : {}
  } catch {
    return {}
  }
}

/** Paint the score and the switches for `chosen` (fact keys). */
export function paintAgreement(doc: Document, root: HTMLElement, chosen: readonly string[]): void {
  const label = agreementLabel(combine(tallies(root), chosen))
  doc.querySelectorAll<HTMLElement>('[data-agreement-score]').forEach((el) => {
    if (el.textContent !== label) el.textContent = label
  })
  root.querySelectorAll<HTMLElement>('[data-fact]').forEach((row) => {
    const on = chosen.includes(row.dataset.fact ?? '')
    row.classList.toggle('off', !on)
    row.querySelector('[data-fact-toggle]')?.setAttribute('aria-checked', on ? 'true' : 'false')
  })
}

let installed = false

/** The live breakdown (a page transition's ghost copy is never it). */
const liveRoot = (doc: Document) =>
  [...doc.querySelectorAll<HTMLElement>('[data-agreement]')].find((el) => !el.closest('.choreo-ghost'))

const chosen = () => prefs().get(KEY) as string[]

function paint(doc: Document): void {
  const root = liveRoot(doc)
  if (root) paintAgreement(doc, root, chosen())
}

/**
 * Paint the page's agreement for the visitor's facts, and keep it painted: one delegated click handler and one
 * preferences subscription for the whole visit, so a soft navigation or a transition's copy of the DOM never leaves
 * a switch without its handler.
 */
export function installAgreement(doc: Document = document): void {
  paint(doc)
  if (installed) return
  installed = true
  prefs().subscribe((_, changed) => {
    if (changed.includes(KEY)) paint(doc)
  })
  doc.addEventListener('click', (e) => {
    const fact = (e.target as Element | null)?.closest<HTMLElement>('[data-agreement] [data-fact-toggle]')
      ?.dataset.factToggle
    if (!fact) return
    const now = chosen()
    const next = now.includes(fact) ? now.filter((k) => k !== fact) : [...now, fact]
    prefs().set(
      KEY,
      FACT_KEYS.filter((k) => next.includes(k)),
    )
  })
  doc.addEventListener('astro:page-load', () => paint(doc))
}
