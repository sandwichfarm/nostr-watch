import { pastelPairFromString } from './pastel'

/**
 * Deterministic relay colours (r2 #3). The hue comes from the old site's
 * `pastelPairFromString`, unchanged, so a relay keeps its colour across the rewrite.
 * The lightness is then clamped so the colour reads as text on the given background
 * at WCAG AA (≥ 4.5:1).
 */
export type Scheme = 'dark' | 'light'

export const DEFAULT_BG: Record<Scheme, string> = { dark: '#0c0d0e', light: '#f6f6f4' }

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function channel(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]
  return (x + 0.05) / (y + 0.05)
}

function rgbToHsl([r, g, b]: [number, number, number]): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const max = Math.max(R, G, B)
  const min = Math.min(R, G, B)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l * 100]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  return [h * 60, s * 100, l * 100]
}

export function hslToHex(h: number, s: number, l: number): string {
  const S = s / 100
  const L = l / 100
  const k = (n: number) => (n + h / 30) % 12
  const a = S * Math.min(L, 1 - L)
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return `#${[f(0), f(8), f(4)]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** The relay's colour for a scheme, readable as text on `bg` (≥ 4.5:1). */
export function relayColor(host: string, scheme: Scheme, bg = DEFAULT_BG[scheme]): string {
  const pair = pastelPairFromString(host)
  const [h, s, l0] = rgbToHsl(hexToRgb(scheme === 'dark' ? pair.dark : pair.light))
  let l = l0
  let out = hslToHex(h, s, l)
  const step = scheme === 'dark' ? 1 : -1
  while (contrast(out, bg) < 4.5 && l >= 0 && l <= 100) {
    l += step
    out = hslToHex(h, s, l)
  }
  return out
}

/** The hue (0–360) the old site would assign to this string. */
export function relayHue(host: string): number {
  return Math.round(rgbToHsl(hexToRgb(pastelPairFromString(host).dark))[0])
}
