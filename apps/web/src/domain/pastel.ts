/**
 * Deterministic pastel color pair from an arbitrary string.
 * Returns two pastels: one for light UI, one for dark UI.
 */

export interface PastelPair {
  light: string // hex color
  dark: string // hex color
}

export function pastelPairFromString(input: string): PastelPair {
  const bytes: Uint8Array = utf8Bytes(input)
  const seed: number = fnv1a32(bytes)
  const rand: () => number = mulberry32(seed)

  // Stable color identity
  const hue: number = Math.floor(rand() * 360)

  // Pastel normalization
  const baseSat: number = 45 + rand() * 20 // 45–65%
  const lightL: number = 82 + rand() * 8 // 82–90%
  const darkL: number = 62 + rand() * 10 // 62–72%
  const darkSat: number = Math.max(35, baseSat - 10)

  return {
    light: hslToHex(hue, baseSat, lightL),
    dark: hslToHex(hue, darkSat, darkL),
  }
}

function utf8Bytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str)
  }

  // UTF‑8 fallback (full Unicode)
  const out: number[] = []
  for (const ch of str) {
    const cp: number = ch.codePointAt(0)!

    if (cp <= 0x7f) {
      out.push(cp)
    } else if (cp <= 0x7ff) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    } else if (cp <= 0xffff) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    } else {
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    }
  }

  return Uint8Array.from(out)
}

// FNV‑1a 32‑bit hash
function fnv1a32(bytes: Uint8Array): number {
  let hash: number = 0x811c9dc5

  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i]
    hash = Math.imul(hash, 0x01000193)
  }

  return hash >>> 0
}

// Deterministic PRNG
function mulberry32(seed: number): () => number {
  let a: number = seed

  return (): number => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t: number = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// HSL → hex
export function hslToHex(h: number, s: number, l: number): string {
  s /= 100
  l /= 100

  const k = (n: number): number => (n + h / 30) % 12
  const a: number = s * Math.min(l, 1 - l)

  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))

  const r: number = Math.round(255 * f(0))
  const g: number = Math.round(255 * f(8))
  const b: number = Math.round(255 * f(4))

  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}

/*
Usage:
const colors = pastelPairFromString("alice");
colors.light; // "#f0bbca"
colors.dark;  // "#da8199"
*/

/**
 * The relay's tint (mockups js/core.js › relayHue): the first two draws of the same seeded PRNG, over the
 * relay's full URL. `h` is the hue (0–359), `j` a 0–1 jitter that nudges saturation and lightness per relay.
 */
export function relayTint(url: string): { h: number; j: number } {
  const rand = mulberry32(fnv1a32(utf8Bytes(url)))
  const h = Math.floor(rand() * 360)
  return { h, j: rand() }
}

/** The relay's colour as CSS (mockups js/core.js › relayColor): readable on the table surface in either scheme. */
export function relayTintColor(url: string, scheme: 'dark' | 'light'): string {
  const { h, j } = relayTint(url)
  return scheme === 'light'
    ? `hsl(${h} ${48 + j * 6}% ${26 + j * 2}%)`
    : `hsl(${h} ${55 + j * 15}% ${70 + j * 6}%)`
}

/** 32-bit FNV-1 over UTF-16 code units (mockups js/core.js › hash32), the identicon's cell hash. */
function hash32(str: string): number {
  let x = 2166136261
  for (const c of str) {
    x ^= c.charCodeAt(0)
    x = Math.imul(x, 16777619)
  }
  return x >>> 0
}

/** Lit cells of the mirrored n×n identicon for a seed (mockups js/core.js › identicon), as [x, y] pairs. */
export function identiconCells(seed: string, n = 5): [number, number][] {
  const out: [number, number][] = []
  for (let y = 0; y < n; y++)
    for (let x = 0; x < Math.ceil(n / 2); x++)
      if ((hash32(`${seed}${x},${y}`) & 3) > 1) {
        out.push([x, y])
        if (n - 1 - x !== x) out.push([n - 1 - x, y])
      }
  return out
}
