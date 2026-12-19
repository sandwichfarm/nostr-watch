// e2e helpers promoted from the mockups (src/choreo-audit.mjs, src/cls.mjs).
// Pages expose `window.__nwChoreo = { current(), audit(root) }` (see src/motion/README.md) when motion is on.
import type { Page } from '@playwright/test'

/** #20: every visible element at t=0 of the enter is controlled by the choreography. */
export async function choreoOrphans(
  page: Page,
): Promise<{ count: number; orphans: string[]; checked: number }> {
  await page.waitForFunction(() => !!(window as any).__nwChoreo?.current?.())
  return page.evaluate(() => {
    const c = (window as any).__nwChoreo
    const tl = c.current()
    tl.pause(0)
    return c.audit(document.querySelector('main:not(.choreo-ghost)'))
  })
}

/** #19: no element of `selector` moves between the end of the enter and `settleMs` later (CLS ≈ 0). */
export async function layoutShift(
  page: Page,
  selector = 'main :is([data-reveal],[data-reveal-auto])',
  settleMs = 1000,
): Promise<string[]> {
  await page.waitForFunction(() => {
    const c = (window as any).__nwChoreo
    return !c?.current?.() || c.current().progress() === 1
  })
  const snap = () =>
    page.$$eval(selector, (els) =>
      els.slice(0, 200).map((e) => {
        const r = e.getBoundingClientRect()
        return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(',')
      }),
    )
  const a = await snap()
  await page.waitForTimeout(settleMs)
  const b = await snap()
  return a.flatMap((v, i) => (v === b[i] ? [] : [`#${i}: ${v} -> ${b[i]}`]))
}

/** Total layout-shift score from the browser (PerformanceObserver), for a hard load. */
export async function clsScore(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((res) => {
        let s = 0
        new PerformanceObserver((l) =>
          l.getEntries().forEach((e: any) => {
            if (!e.hadRecentInput) s += e.value
          }),
        ).observe({ type: 'layout-shift', buffered: true })
        setTimeout(() => res(s), 500)
      }),
  )
}
