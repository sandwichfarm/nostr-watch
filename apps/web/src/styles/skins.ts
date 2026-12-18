// Skin registry and the lazy loader. Switching a skin is only an attribute change on <html>; the CSS for a
// non-default skin is fetched once, on demand (the head script preloads a stored non-default skin before paint).
export const DEFAULT_SKIN = 'refined-graphite'
export const SKINS = [
  'refined-graphite',
  'graphite',
  'refined',
  'phosphor',
  'instrument',
  'soft',
  'tui',
  'paper',
  'hud',
  'brutal',
] as const
export type Skin = (typeof SKINS)[number]
export const isSkin = (v: unknown): v is Skin =>
  typeof v === 'string' && (SKINS as readonly string[]).includes(v)
export const skinHref = (skin: Skin, base = '/skins/'): string | null =>
  skin === DEFAULT_SKIN ? null : `${base}${skin}.css`

export function ensureSkinCss(
  skin: Skin,
  doc: Document = document,
  base = '/skins/',
): HTMLLinkElement | null {
  const href = skinHref(skin, base)
  if (!href) return null
  const existing = doc.querySelector<HTMLLinkElement>(`link[data-skin-css="${skin}"]`)
  if (existing) return existing
  const link = doc.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  link.dataset.skinCss = skin
  doc.head.append(link)
  return link
}

export function applySkin(skin: unknown, doc: Document = document, base = '/skins/'): Skin {
  const s = isSkin(skin) ? skin : DEFAULT_SKIN
  ensureSkinCss(s, doc, base)
  doc.documentElement.dataset.skin = s
  return s
}

export const FONTS = ['geist', 'inter', 'plex', 'jetbrains', 'commit', 'martian', 'fragment'] as const
export type Font = (typeof FONTS)[number]
export const isFont = (v: unknown): v is Font =>
  typeof v === 'string' && (FONTS as readonly string[]).includes(v)
export function applyFont(font: unknown, doc: Document = document, base = '/fonts/css/'): Font {
  const f = isFont(font) ? font : 'geist'
  if (f !== 'geist' && !doc.querySelector(`link[data-font-css="${f}"]`)) {
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = `${base}${f}.css`
    link.dataset.fontCss = f
    doc.head.append(link)
  }
  if (f === 'geist') delete doc.documentElement.dataset.font
  else doc.documentElement.dataset.font = f
  return f
}

/** Heading faces (preferences › appearance › headings): sans is the pairing's own face; the pixel faces load on demand. */
export const DISPLAYS = ['sans', 'departure', 'geist-pixel', 'silkscreen'] as const
export type Display = (typeof DISPLAYS)[number]
export const isDisplay = (v: unknown): v is Display =>
  typeof v === 'string' && (DISPLAYS as readonly string[]).includes(v)
export function applyDisplay(display: unknown, doc: Document = document, base = '/fonts/css/'): Display {
  const d = isDisplay(display) ? display : 'sans'
  if (d !== 'sans' && !doc.querySelector(`link[data-display-css="${d}"]`)) {
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = `${base}${d}.css`
    link.dataset.displayCss = d
    doc.head.append(link)
  }
  doc.documentElement.dataset.display = d
  return d
}
