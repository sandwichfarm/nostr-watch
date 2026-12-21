// Interface scale for large screens. The layout is tuned for a laptop-sized viewport (REF_W × REF_H CSS px);
// on anything larger the whole page is enlarged with CSS `zoom` on <html> until it fills the viewport the way it
// fills a laptop. The factor is published as `--ui-zoom` on <html>; base.css applies it, and rules sized in
// viewport units divide by it (a zoomed 100vh is otherwise `zoom` viewports tall).
//
// Only browsers with standardized zoom (`currentCSSZoom`) are scaled: there getBoundingClientRect and pointer
// coordinates are visual (zoomed) px while inline px styles are layout px, so code that positions elements
// from a measured rect converts with scale.ts › cssRect() / uiZoom().
//
// Head-script only (it inlines these with toString): keep client code on scale.ts so this stays out of bundles.

/** w × h: the laptop-sized viewport the layout is tuned for. minW × minH: the smallest layout the scale may
 * leave (browser zoom on top of it), still wider than every desktop breakpoint, which see the unzoomed viewport. */
export const SCALE_REF = { w: 1720, h: 960, minW: 1280, minH: 720, max: 3 }

export type ScaleConfig = typeof SCALE_REF

/**
 * The zoom for a w × h viewport: 1 up to the reference size, then the smaller of the two axis ratios.
 * k is the browser zoom since load: the fit is measured at the load-time zoom, so ctrl +/- still works, down
 * to a minW × minH layout.
 */
export function fitScale(w: number, h: number, c: ScaleConfig, k: number): number {
  var s = Math.min((w * k) / c.w, (h * k) / c.h, w / c.minW, h / c.minH)
  if (!(s > 1)) return 1
  return Math.min(c.max, Math.floor(s * 100) / 100)
}

/**
 * Runs in the page head (after bootPrefs has set data-scale), and stays installed for the page's lifetime:
 * re-fits on resize, after a soft navigation rewrites <html>'s attributes, and when the scale pref changes.
 * Self-contained: it must not reference anything outside its body (fitScale is passed in).
 *
 * Browser zoom (ctrl +/-) changes innerWidth and devicePixelRatio together. The viewport is measured in the
 * CSS px of the zoom level the page loaded at, so the auto scale holds still and browser zoom still enlarges
 * or shrinks the page (see fitScale for the floor). A changed screen (the window moved to another display)
 * re-bases the measurement. A zoom level already set when the page loads counts as the base.
 */
export function bootScale(
  c: ScaleConfig,
  fit: (w: number, h: number, c: ScaleConfig, k: number) => number,
  win: Window,
  root: HTMLElement,
): number {
  if (!('currentCSSZoom' in root)) return 1
  var dpr0 = win.devicePixelRatio || 1
  var scr0 = win.screen ? win.screen.width + 'x' + win.screen.height : ''
  var current = 0
  var apply = function () {
    var dpr = win.devicePixelRatio || 1
    var scr = win.screen ? win.screen.width + 'x' + win.screen.height : ''
    if (scr !== scr0) {
      scr0 = scr
      dpr0 = dpr
    }
    var s =
      root.getAttribute('data-scale') === 'off' ? 1 : fit(win.innerWidth, win.innerHeight, c, dpr / dpr0)
    var set = root.style.getPropertyValue('--ui-zoom')
    if (s === 1) {
      if (set) root.style.removeProperty('--ui-zoom')
    } else if (set !== String(s)) root.style.setProperty('--ui-zoom', String(s))
    current = s
    return s
  }
  win.addEventListener('resize', apply)
  // a soft navigation replaces <html>'s attributes (style included); the pref UI flips data-scale
  if (typeof MutationObserver === 'function')
    new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ['style', 'data-scale'] })
  apply()
  return current
}
