// Motion tokens (ux motion.md, mockups CHANGES-r2 #20/#21). No linear or default eases anywhere.
export const EASE = {
  enter: 'expo.out', // cubic-bezier(.16,1,.3,1): arriving
  exit: 'power2.in', // leaving (only for non-mirrored exits)
  emphasis: 'back.out(1.4)', // small elements only
  data: 'power1.inOut', // lines and charts drawing
  move: 'expo.inOut', // shared-element morphs
  step: (n: number) => `steps(${n})`, // pixel effects
} as const

export const TIME = {
  /** exits replay the enter in reverse, this much faster (#21) */
  exitScale: 1.8,
  /** each group starts at this fraction of the previous group's span (#20) */
  overlap: 0.45,
  /** the enter starts once the exit has used this share of its duration */
  enterAfterExit: 0.5,
  morph: 0.42,
  reducedFade: 0.14,
  /** hard cap: a ghost page is removed after this many seconds whatever happens */
  ghostMax: 2.5,
  /** the longest an enter waits for an island that replaces its page's static content (router awaitIslands) */
  islandWait: 1.5,
} as const

export const ROLES = [
  'crumb',
  'title',
  'rule',
  'toolbar',
  'head',
  'row',
  'card',
  'board',
  'chart',
  'number',
] as const
export type Role = (typeof ROLES)[number]
export const ORDER: Record<Role, number> = {
  crumb: 0,
  title: 1,
  rule: 1,
  toolbar: 2,
  head: 3,
  row: 4,
  card: 5,
  board: 6,
  chart: 7,
  number: 8,
}

const clipR = 'inset(0% 100% 0% 0%)'
export type Dir = 'forward' | 'back' | 'lateral'
export type Vars = Record<string, unknown> & { duration: number }
/** the from-state and timing of each role's reveal primitive (cascade) */
export const PRIM: Record<Role, (dir: Dir) => Vars> = {
  crumb: () => ({ opacity: 0, y: -6, duration: 0.26, ease: EASE.enter }),
  title: () => ({ clipPath: clipR, opacity: 0.001, duration: 0.42, ease: EASE.enter }),
  rule: () => ({ scaleX: 0, transformOrigin: '0 50%', duration: 0.4, ease: EASE.step(8) }),
  toolbar: () => ({ opacity: 0, y: -8, duration: 0.32, ease: EASE.enter }),
  head: () => ({ clipPath: clipR, opacity: 0.001, duration: 0.34, ease: EASE.enter }),
  row: () => ({ opacity: 0, y: -10, duration: 0.36, ease: EASE.enter }),
  card: (dir) => ({
    opacity: 0,
    y: 12,
    x: dir === 'back' ? -10 : dir === 'forward' ? 10 : 0,
    duration: 0.5,
    ease: EASE.enter,
  }),
  board: () => ({ opacity: 0, duration: 0.3, ease: EASE.step(4) }),
  chart: () => ({ clipPath: clipR, opacity: 0.001, duration: 0.6, ease: EASE.data }),
  number: () => ({ opacity: 0, y: 6, scale: 0.98, duration: 0.4, ease: EASE.enter }),
}
/** only compositor-friendly properties are ever animated or cleared (#19: zero layout shift) */
export const CLEAR = 'opacity,transform,clipPath,filter'
export const ANIMATABLE = new Set([
  'opacity',
  'x',
  'y',
  'scale',
  'scaleX',
  'scaleY',
  'clipPath',
  'filter',
  'transformOrigin',
])
