// Deferral helpers for the initial load (perf budgets, progress/perf.md). The static HTML already renders the
// full data, so live and interactive layers load after first paint: `whenIdle` for above-the-fold
// enhancements, `whenVisible` for content further down. Both are tiny and dependency-free on purpose.

type IdleWin = { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }

/** Run `fn` when the browser is idle (at most `timeout` ms later). */
export function whenIdle(fn: () => void, timeout = 1500): void {
  const w = globalThis as unknown as IdleWin
  if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(fn, { timeout })
  else setTimeout(fn, 1)
}

/** Run `fn` once any of `els` comes near the viewport (idle fallback without IntersectionObserver). */
export function whenVisible(els: Element[], fn: () => void, rootMargin = '200px'): void {
  if (!els.length) return
  if (typeof IntersectionObserver !== 'function') return whenIdle(fn)
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      fn()
    },
    { rootMargin },
  )
  els.forEach((el) => io.observe(el))
}

/**
 * Load an island module once the current page has a matching placeholder: at idle (the static table above
 * the fold is already visible), when it comes into view, or at once when it is the page's only content. Checked again after every ClientRouter swap until
 * it has loaded; from then on the island module remounts itself on `astro:page-load`.
 */
export function deferIslands(
  selector: string,
  load: () => Promise<unknown>,
  how: 'now' | 'idle' | 'visible' = 'idle',
  doc: Document = document,
  /** also load at once on a press in the static markup (layouts/press-queue.ts), so no click is ever dead */
  wake?: (selector: string, go: () => void, doc: Document) => void,
): void {
  let started = false
  const go = () => {
    if (started) return
    started = true
    load().catch(() => (started = false)) // aborted by a navigation: the next page-load retries
  }
  const check = () => {
    if (started) return
    const els = [...doc.querySelectorAll(selector)]
    if (!els.length) return
    if (how === 'visible') whenVisible(els, go)
    else if (how === 'idle') whenIdle(go)
    else go() // the island is the page's content (nothing static behind it): load at once
  }
  check()
  doc.addEventListener('astro:page-load', check)
  wake?.(selector, go, doc)
}
