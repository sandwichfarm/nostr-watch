/**
 * Mounts the monitors (MonitorsView) / operators (OperatorsView) / software (TableView) islands into `[data-table-island-host]` placeholders.
 * Same CSP-safe pattern as islands/relays/mount.ts: bundled same-origin script, no `client:*`,
 * remount after each ClientRouter swap. Rows come from the page's data.json twin, sanitized by the spec.
 */
import { mount, unmount } from 'svelte'
import { adoptLate } from '../../motion/router'
import TableView from './TableView.svelte'
import MonitorsView from './MonitorsView.svelte'
import OperatorsView from './OperatorsView.svelte'
import { SPECS, toMonitorRows, toOperatorRows, type TableId } from '../../table/others.ts'

type Mounted = ReturnType<typeof mount>
const live = new Map<Element, Mounted>()

export async function mountTableIslands(
  root: ParentNode = document,
  load: typeof fetch = fetch,
): Promise<number> {
  let n = 0
  for (const el of root.querySelectorAll<HTMLElement>('[data-table-island-host]')) {
    if (live.has(el)) continue
    const id = el.dataset.tableIslandHost as TableId
    if (!Object.hasOwn(SPECS, id)) continue
    const src = el.dataset.src ?? 'data.json'
    if (!/^[a-z0-9/_.-]+$/i.test(src)) continue // same-origin relative paths only
    try {
      const res = await load(src)
      const body = (await res.json()) as { data?: unknown }
      const spec = SPECS[id]()
      const rows = spec.toRows(body.data)
      if (!rows.length || live.has(el)) continue
      el.replaceChildren()
      // the monitors and operators pages are the mockup's own views (head, table.dt); software shares the
      // generic island
      const at = Number(el.dataset.at)
      const known = Number(el.dataset.known)
      live.set(
        el,
        id === 'operators'
          ? mount(OperatorsView, {
              target: el,
              props: {
                rows: toOperatorRows(body.data),
                known: Number.isFinite(known) && known >= 0 ? known : rows.length,
              },
            })
          : id === 'monitors'
            ? mount(MonitorsView, {
                target: el,
                props: {
                  rows: toMonitorRows(body.data),
                  at: Number.isFinite(at) && at > 0 ? at : Date.now() / 1000,
                },
              })
            : mount(TableView, { target: el, props: { spec: spec as never, rows: rows as never[] } }),
      )
      adoptLate(el)
      n++
    } catch {
      /* keep the static table */
    }
  }
  return n
}

export function installTableIslands(): void {
  void mountTableIslands()
  document.addEventListener('astro:before-swap', () => {
    for (const [, m] of live) void unmount(m)
    live.clear()
  })
  document.addEventListener('astro:page-load', () => void mountTableIslands())
}
