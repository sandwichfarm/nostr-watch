// The monitor page's agreement: the vitals tile, its details button and the agreement panel (a strip per fact where
// monitors differ, this monitor among the others; chips for the facts everyone matches and the ones never compared).
// Everything follows the visitor's settings (prefs › monitors.agreement*), kept between visits; the page is
// prerendered with the defaults and repainted here.
import { prefs, type PrefKey } from '../prefs/index.ts'
import {
  FACT_KEYS,
  agreementLabel,
  agreementView,
  type Consensus,
  type FactRow,
  type Peer,
  type RttTolerance,
  type ScoreSettings,
  type Tallies,
  type Weigh,
} from '../domain/agreement.ts'

const K = {
  facts: 'monitors.agreement',
  weigh: 'monitors.agreementWeigh',
  consensus: 'monitors.agreementConsensus',
  rtt: 'monitors.agreementRtt',
  open: 'monitors.agreementOpen',
} as const satisfies Record<string, string>
const KEYS = Object.values(K) as string[]
const SVG = 'http://www.w3.org/2000/svg'

export function settings(): ScoreSettings {
  const p = prefs()
  return {
    facts: p.get(K.facts as PrefKey) as string[],
    weigh: p.get(K.weigh as PrefKey) as Weigh,
    consensus: p.get(K.consensus as PrefKey) as Consensus,
    tolerance: p.get(K.rtt as PrefKey) as RttTolerance,
  }
}

const json = <T>(raw: string | undefined, empty: T): T => {
  try {
    const v: unknown = JSON.parse(raw ?? '')
    return v && typeof v === 'object' ? (v as T) : empty
  } catch {
    return empty
  }
}

const pct = (share: number) => `${Math.round(share * 100)}%`
const el = <T extends keyof HTMLElementTagNameMap>(doc: Document, tag: T, cls?: string, text?: string) => {
  const e = doc.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function strip(doc: Document, r: FactRow, name: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'agree-strip')
  svg.setAttribute('role', 'img')
  const own = r.own ? r.own[0] / r.own[1] : null
  const shares = r.peers.map((p) => p.share)
  svg.setAttribute(
    'aria-label',
    `${r.label}: ${own === null ? 'not compared' : pct(own)} for ${name}` +
      (shares.length
        ? `, the other monitors ${pct(Math.min(...shares))} to ${pct(Math.max(...shares))}`
        : ''),
  )
  const line = doc.createElementNS(SVG, 'line')
  for (const [a, v] of [
    ['x1', '0'],
    ['x2', '100%'],
    ['y1', '50%'],
    ['y2', '50%'],
  ] as const)
    line.setAttribute(a, v)
  svg.append(line)
  const dot = (share: number, cls: string, title: string) => {
    const c = doc.createElementNS(SVG, 'circle')
    c.setAttribute('cx', `${(share * 100).toFixed(2)}%`)
    c.setAttribute('cy', '50%')
    c.setAttribute('class', cls)
    const t = doc.createElementNS(SVG, 'title')
    t.textContent = title
    c.append(t)
    svg.append(c)
  }
  for (const p of r.peers) dot(p.share, 'peer', `${p.name}: ${pct(p.share)}`)
  if (r.own && own !== null) dot(own, 'own', `${name}: ${pct(own)} (${r.own[0]} of ${r.own[1]} relays)`)
  return svg
}

function factButton(doc: Document, r: FactRow, text: string): HTMLButtonElement {
  const b = el(doc, 'button', 'agree-fact', text)
  b.type = 'button'
  b.dataset.agreeFact = r.fact
  b.setAttribute('aria-pressed', String(r.on))
  b.title = `${r.on ? 'counted' : 'not counted'}: ${r.hint}`
  return b
}

function chips(doc: Document, label: string, rows: FactRow[], count: boolean): HTMLElement | null {
  if (!rows.length) return null
  const p = el(doc, 'div', 'agree-chips')
  p.append(el(doc, 'span', 'muted', label))
  for (const r of rows) {
    const b = factButton(doc, r, r.label)
    if (count && r.own) b.append(el(doc, 'b', undefined, ` ${r.own[1]}`))
    p.append(b)
  }
  return p
}

const WEIGH_TEXT: Record<Weigh, string> = {
  fact: 'the mean of the counted facts',
  relay: 'all matches over all comparisons of the counted facts',
  weakest: 'the weakest counted fact',
}

/** Paint the tile, its button and (when there is one) the panel for the current settings. */
export function paintAgreement(doc: Document): void {
  const root = [...doc.querySelectorAll<HTMLElement>('[data-agreement]')].find(
    (e) => !e.closest('.choreo-ghost'),
  )
  const s = settings()
  const open = prefs().get(K.open as PrefKey) === true
  // the head script sets <html data-agree-open> before first paint (prefs registry `attr`); this keeps it in step
  doc.documentElement.toggleAttribute('data-agree-open', open)
  doc.querySelectorAll('[data-agree-toggle]').forEach((b) => b.setAttribute('aria-expanded', String(open)))
  if (!root) return
  const name = doc.querySelector('h1')?.textContent?.trim() || 'this monitor'
  const view = agreementView(json<Tallies>(root.dataset.tallies, {}), json<Peer[]>(root.dataset.peers, []), s)
  const label = agreementLabel(view.score)
  doc.querySelectorAll('[data-agreement-score]').forEach((e) => {
    if (e.textContent !== label) e.textContent = label
  })
  root.querySelectorAll<HTMLElement>('[data-agree-set]').forEach((b) => {
    const v = prefs().get(b.dataset.agreeSet as PrefKey)
    b.setAttribute('aria-pressed', String(v === b.dataset.value))
  })
  const compared = view.rows.length + view.unanimous.length
  const short = view.rows.filter((r) => r.own && r.own[0] < r.own[1]).length
  const lead = root.querySelector('[data-agree-lead]')
  if (lead)
    lead.textContent = `differs from the others on ${short} of ${compared} compared facts · score ${label}, ${WEIGH_TEXT[s.weigh]}`
  const body = root.querySelector<HTMLElement>('[data-agree-body]')
  if (!body) return
  const parts: HTMLElement[] = []
  if (view.rows.length) {
    const list = el(doc, 'div', 'agree-rows')
    const ticks = el(doc, 'span', 'agree-ticks')
    ticks.append(
      el(doc, 'i', undefined, '0%'),
      el(doc, 'i', undefined, '50%'),
      el(doc, 'i', undefined, '100%'),
    )
    const axis = el(doc, 'div', 'agree-axis muted')
    axis.append(el(doc, 'span', undefined, 'fact'), ticks, el(doc, 'span', undefined, 'matched'))
    list.append(axis)
    for (const r of view.rows) {
      const row = el(doc, 'div', r.on ? 'agree-row' : 'agree-row off')
      const val = el(doc, 'span', 'agree-val')
      val.append(
        el(doc, 'b', undefined, r.own ? pct(r.own[0] / r.own[1]) : '—'),
        el(doc, 'span', 'muted', r.own ? ` ${r.own[0]}/${r.own[1]}` : ' not compared'),
      )
      row.append(factButton(doc, r, r.label), strip(doc, r, name), val)
      list.append(row)
    }
    parts.push(list)
  }
  for (const c of [
    chips(doc, 'every monitor matches every time', view.unanimous, true),
    chips(doc, 'not compared', view.none, false),
  ])
    if (c) parts.push(c)
  body.replaceChildren(...parts)
}

let installed = false

/**
 * One delegated click handler and one preferences subscription for the whole visit, so a soft navigation or a
 * transition's copy of the DOM never leaves a control without its handler.
 */
export function installAgreement(doc: Document = document): void {
  paintAgreement(doc)
  if (installed) return
  installed = true
  const store = prefs()
  store.subscribe((_, changed) => {
    if (changed.some((k) => KEYS.includes(k))) paintAgreement(doc)
  })
  doc.addEventListener('click', (e) => {
    const t = e.target as Element | null
    if (t?.closest('[data-agree-toggle]')) {
      const open = store.get(K.open as PrefKey) !== true
      store.set(K.open as PrefKey, open)
      if (open) doc.getElementById('agreement')?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    const set = t?.closest<HTMLElement>('[data-agreement] [data-agree-set]')
    if (set?.dataset.agreeSet) {
      store.set(set.dataset.agreeSet as PrefKey, set.dataset.value)
      return
    }
    const fact = t?.closest<HTMLElement>('[data-agreement] [data-agree-fact]')?.dataset.agreeFact
    if (!fact) return
    const now = store.get(K.facts as PrefKey) as string[]
    const next = now.includes(fact) ? now.filter((k) => k !== fact) : [...now, fact]
    store.set(
      K.facts as PrefKey,
      FACT_KEYS.filter((k) => next.includes(k)),
    )
  })
  doc.addEventListener('astro:page-load', () => paintAgreement(doc))
}
