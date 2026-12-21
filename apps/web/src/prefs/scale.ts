// Layout px helpers for the large-screen scale (scale-boot.ts zooms <html> by --ui-zoom on big viewports).
// Under CSS zoom getBoundingClientRect and pointer coordinates are visual px, while inline px styles and
// transforms are layout px that the zoom scales again: convert measured rects before positioning with them.

/** The zoom applied to the page (1 when unscaled). */
export function uiZoom(doc: Document = document): number {
  var z = (doc.documentElement as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom
  return typeof z === 'number' && z > 0 ? z : 1
}

/** getBoundingClientRect in layout (CSS) px: what an inline `left`/`top`/`width` or a transform expects. */
export function cssRect(el: Element): DOMRect {
  var r = el.getBoundingClientRect()
  var z = uiZoom(el.ownerDocument)
  return z === 1 ? r : new DOMRect(r.left / z, r.top / z, r.width / z, r.height / z)
}

/** The viewport in layout (CSS) px. */
export function cssViewport(doc: Document = document): { w: number; h: number } {
  var z = uiZoom(doc)
  var win = doc.defaultView!
  return { w: win.innerWidth / z, h: win.innerHeight / z }
}
