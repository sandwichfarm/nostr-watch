// GSAP is lazy: it is only fetched when motion is `full` or `reduced` and something animates.
export type Gsap = typeof import('gsap').gsap
let loading: Promise<Gsap> | null = null
let loaded: Gsap | null = null

export function loadGsap(importer: () => Promise<{ gsap: Gsap }> = () => import('gsap')): Promise<Gsap> {
  loading ??= importer().then((m) => (loaded = m.gsap))
  return loading
}
/** synchronous access once loaded (null before) */
export const gsapNow = (): Gsap | null => loaded
export const _resetGsap = () => {
  loading = null
  loaded = null
}
