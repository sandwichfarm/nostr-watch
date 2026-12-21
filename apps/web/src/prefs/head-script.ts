// The inlined <head> script: applies appearance and motion prefs as <html data-*> before first paint, so there
// is never a flash of the wrong skin, scheme, font, density or motion mode. It is generated from the registry
// (one source of truth) and is self-contained: `bootPrefs` must not reference anything outside its body.
// The CSP allows it by hash (security/csp.ts hashes HEAD_SCRIPT).
import { REGISTRY, type BoolDef, type EnumDef } from './registry'
import { STORAGE_KEY } from './store'
import { DEFAULT_SKIN } from '../styles/skins'
import { SCALE_REF, bootScale, fitScale } from './scale-boot'

export type BootEntry = { k: string; a: string; p?: string; s?: boolean; o: readonly string[]; d: string }
export type BootBool = { k: string; a: string; d: boolean }
export type BootConfig = {
  key: string
  skin0: string
  skinBase: string
  fontBase: string
  pre?: boolean
  e: BootEntry[]
  /** boolean prefs shown as the presence of <html data-*> (relay colours, scanlines) */
  b?: BootBool[]
}

export const BOOT_CONFIG: BootConfig = {
  key: STORAGE_KEY,
  pre: true,
  skin0: DEFAULT_SKIN,
  skinBase: '/skins/',
  fontBase: '/fonts/css/',
  e: REGISTRY.filter((d) => 'attr' in d && d.type === 'enum').map((d) => {
    const def = d as EnumDef & { attr: string }
    return {
      k: def.key,
      a: def.attr,
      p: def.url?.param,
      s: def.url?.persist,
      o: def.options,
      d: def.default as string,
    }
  }),
  b: REGISTRY.filter((d) => 'attr' in d && d.type === 'bool').map((d) => {
    const def = d as BoolDef & { attr: string }
    return { k: def.key, a: def.attr, d: def.default }
  }),
}

/** Runs in the page head. Returns the applied attribute map (used by tests). */
export function bootPrefs(
  c: BootConfig,
  doc: Document,
  storage: Pick<Storage, 'getItem'> | null,
  search: string,
  mm: ((q: string) => { matches: boolean }) | null,
): Record<string, string> {
  var stored: Record<string, unknown> = {}
  try {
    var raw = storage && storage.getItem(c.key)
    var obj = raw ? JSON.parse(raw) : null
    if (obj && typeof obj === 'object') stored = obj
  } catch (e) {
    stored = {}
  }
  var q = new URLSearchParams(search)
  var out: Record<string, string> = {}
  var root = doc.documentElement
  for (var i = 0; i < c.e.length; i++) {
    var en = c.e[i]!
    var v: unknown = en.p && q.has(en.p) ? q.get(en.p) : stored[en.k]
    var val = typeof v === 'string' && en.o.indexOf(v) >= 0 ? v : en.d
    if (en.a === 'motion' && val === 'system') {
      val = mm && mm('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'
    }
    if (en.a === 'scheme' && val === 'system') {
      val = mm && mm('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
    }
    out[en.a] = val
    // density "auto" leaves the attribute off so tokens.css picks compact or comfortable by pointer type
    if (en.a === 'density' && val === 'auto') root.removeAttribute('data-density')
    else root.setAttribute('data-' + en.a, val)
  }
  var bs = c.b || []
  for (var j = 0; j < bs.length; j++) {
    var bo = bs[j]!
    var bv = typeof stored[bo.k] === 'boolean' ? stored[bo.k] : bo.d
    out[bo.a] = bv ? '1' : ''
    if (bv) root.setAttribute('data-' + bo.a, '')
    else root.removeAttribute('data-' + bo.a)
  }
  var link = function (href: string, attr: string, name: string) {
    if (doc.querySelector('link[' + attr + '="' + name + '"]')) return
    var l = doc.createElement('link')
    l.rel = 'stylesheet'
    l.href = href
    l.setAttribute(attr, name)
    doc.head.appendChild(l)
  }
  if (out.skin && out.skin !== c.skin0) link(c.skinBase + out.skin + '.css', 'data-skin-css', out.skin)
  if (out.font && out.font !== 'geist') link(c.fontBase + out.font + '.css', 'data-font-css', out.font)
  else root.removeAttribute('data-font')
  if (out.display && out.display !== 'sans')
    link(c.fontBase + out.display + '.css', 'data-display-css', out.display)
  if (out.motion === 'full' && c.pre) {
    root.classList.add('nw-pre-enter')
    setTimeout(function () {
      // a soft navigation's hold (motion/router › hold, marked nw-held) is the router's to release, not this one's
      if (!root.classList.contains('nw-held')) root.classList.remove('nw-pre-enter')
    }, 800)
  }
  return out
}

/** SCALE_REF as a JS object literal of numbers: nothing but digits reaches the script text. */
const SCALE_LITERAL = `{w:${Number(SCALE_REF.w)},h:${Number(SCALE_REF.h)},minW:${Number(SCALE_REF.minW)},minH:${Number(SCALE_REF.minH)},max:${Number(SCALE_REF.max)}}`

/** The exact inline script text: a build-time constant with no user data. Layouts inline it in <head>
 * (see README for the one sanctioned way); security/csp.ts hashes this same string for `script-src`. */
export const HEAD_SCRIPT = `(${bootPrefs.toString()})(${JSON.stringify(BOOT_CONFIG)},document,(function(){try{return localStorage}catch(e){return null}})(),location.search,window.matchMedia?function(q){return window.matchMedia(q)}:null);(${bootScale.toString()})(${SCALE_LITERAL},${fitScale.toString()},window,document.documentElement);`
